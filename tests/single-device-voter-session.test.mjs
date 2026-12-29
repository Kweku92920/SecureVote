/**
 * Automated security & integration tests for strict single-device voter secret code access:
 *  - Exclusive active session per voter secret code (server-side HttpOnly device binding)
 *  - Exact conflict message on second device / second browser (even on identical IP)
 *  - Same active device allowed across IP/network changes
 *  - Atomic concurrency safety (10 simultaneous login attempts -> exactly 1 wins)
 *  - Enforcement across EVERY voter-facing API endpoint (missing/replayed/wrong binding cookie)
 *  - Remote forced logout blocked when device binding cookie does not match
 *  - Valid logout immediately frees the secret code for another device
 *  - Session expiration rejects requests AND allows atomic reclaim (concurrent reclaim race)
 *  - Completing voting revokes secret code AND invalidates all associated sessions atomically
 *  - Post-commit idempotent replay & confirmation check with matching submissionId remain intact
 *  - Admin revocation, code regeneration, status downgrade to Pending, and voter deletion invalidate sessions
 *  - Full compatibility with optional Super Admin Registered Device Restriction
 *  - No secretCode, tokenHash, or deviceBindingHash leaks in API responses
 *
 * Uses strictly isolated in-memory storage (never touches MongoDB Atlas).
 */

import assert from "node:assert/strict";
import http from "node:http";
import {
  SESSION_ACTIVE_CONFLICT_MESSAGE,
  VOTER_DEVICE_COOKIE_NAME,
  VOTER_SESSION_COOKIE_NAME,
} from "../backend/src/voterSessionService.js";
import { DEVICE_COOKIE_NAME } from "../backend/src/deviceService.js";

delete process.env.DATABASE_URL;
delete process.env.MONGODB_URI;
delete process.env.K_SERVICE;
delete process.env.VERCEL;
process.env.NODE_ENV = "test";

const { app, flushAuditLogs } = await import("../backend/src/server.js");
const { prisma } = await import("../backend/src/prisma.js");

const server = http.createServer(app);
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}`;

const extractAllCookies = (res) => {
  const list = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
  const raw = list.length
    ? list
    : (res.headers.get("set-cookie") || "").split(/,\s*(?=[^;=\s]+=)/);
  return raw
    .map((h) => h.split(";")[0].trim())
    .filter((pair) => pair.includes("="));
};

const mergeCookies = (...sources) => {
  const map = new Map();
  for (const src of sources) {
    if (!src) continue;
    const parts = Array.isArray(src) ? src : String(src).split(";").map((s) => s.trim());
    for (const part of parts) {
      if (!part || !part.includes("=")) continue;
      const eq = part.indexOf("=");
      map.set(part.slice(0, eq).trim(), part.slice(eq + 1).trim());
    }
  }
  return Array.from(map.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
};

const req = async (method, urlPath, { body, token, cookie, headers = {} } = {}) => {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      "X-Requested-With": "SecureVote",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: res.status, headers: res.headers, json, text };
};

let passed = 0;
const test = async (name, fn) => {
  await fn();
  passed += 1;
  console.log(`PASS: ${name}`);
};

try {
  // Bootstrap Super Admin + active election + candidates + voters
  const setupRes = await req("POST", "/api/auth/admin/setup", {
    body: {
      name: "Root Super Admin",
      username: "superadmin",
      password: "StrongPassword123!",
    },
  });
  assert.equal(setupRes.status, 201);
  const superToken = setupRes.json.token;

  const election = await prisma.election.create({
    data: { title: "Single Device Test Election", status: "active", candidates: [] },
  });
  await prisma.position.create({
    data: { electionId: election.id, title: "President", description: "Lead", order: 0 },
  });
  const candidate = await prisma.candidate.create({
    data: { electionId: election.id, name: "Candidate One", position: "President", party: "Party A" },
  });

  const makeVoter = async (suffix, status = "Verified") =>
    prisma.voter.create({
      data: {
        name: `Single Device Voter ${suffix}`,
        phone: `+15559990${suffix}`,
        secretCode: `VOT-SD-${suffix}`,
        status,
      },
    });

  const voterA = await makeVoter("1001");
  const voterB = await makeVoter("1002");
  const voterC = await makeVoter("1003");
  const voterD = await makeVoter("1004");
  const voterE = await makeVoter("1005");
  const voterF = await makeVoter("1006");
  const voterG = await makeVoter("1007");
  const voterH = await makeVoter("1008");
  const voterI = await makeVoter("1009");
  const voterJ = await makeVoter("1010");

  await test("1. Login issues HttpOnly session + device binding cookies and strips secrets from JSON", async () => {
    const res = await req("POST", "/api/auth/voter", {
      body: { secretCode: voterA.secretCode },
    });
    assert.equal(res.status, 200);
    assert.ok(res.json.sessionToken && res.json.sessionToken.length >= 30);
    assert.equal(res.json.user.secretCode, undefined, "Raw secretCode must never be returned");
    assert.equal(res.json.user.tokenHash, undefined);
    assert.equal(res.json.user.deviceBindingHash, undefined);
    assert.equal(res.json.deviceBindingToken, undefined, "Device binding token must remain HttpOnly cookie only");

    const setCookies = res.headers.getSetCookie();
    const sessionSet = setCookies.find((c) => c.startsWith(`${VOTER_SESSION_COOKIE_NAME}=`));
    const deviceSet = setCookies.find((c) => c.startsWith(`${VOTER_DEVICE_COOKIE_NAME}=`));
    assert.ok(sessionSet && sessionSet.includes("HttpOnly"));
    assert.ok(deviceSet && deviceSet.includes("HttpOnly"));

    const cookie = mergeCookies(extractAllCookies(res));

    // Session status check & me endpoint succeed on the bound device
    const statusRes = await req("GET", "/api/auth/voter/session", { token: res.json.sessionToken, cookie });
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.json.authenticated, true);
    assert.equal(statusRes.json.user.secretCode, undefined);

    const meRes = await req("GET", "/api/auth/voter/me", { token: res.json.sessionToken, cookie });
    assert.equal(meRes.status, 200);
    assert.equal(meRes.json.user.id, voterA.id);

    // Same device keeps access even if IP/network changes (Wi-Fi -> mobile data)
    const ipChangeRes = await req("GET", `/api/positions/active?voterId=${voterA.id}`, {
      token: res.json.sessionToken,
      cookie,
      headers: { "X-Forwarded-For": "203.0.113.55" },
    });
    assert.equal(ipChangeRes.status, 200);

    // Second device rejected with exact required conflict message
    const secondDevice = await req("POST", "/api/auth/voter", {
      body: { secretCode: voterA.secretCode },
      headers: { "X-Forwarded-For": "198.51.100.77", "User-Agent": "MobileSafari/18.0" },
    });
    assert.equal(secondDevice.status, 409);
    assert.equal(secondDevice.json.code, "SESSION_ACTIVE_ON_OTHER_DEVICE");
    assert.equal(secondDevice.json.message, SESSION_ACTIVE_CONFLICT_MESSAGE);

    // Different browser on the EXACT SAME IP is also rejected
    const sameIpOtherBrowser = await req("POST", "/api/auth/voter", {
      body: { secretCode: voterA.secretCode },
      headers: { "X-Forwarded-For": "203.0.113.55", "User-Agent": "Firefox/135.0" },
    });
    assert.equal(sameIpOtherBrowser.status, 409);
    assert.equal(sameIpOtherBrowser.json.message, SESSION_ACTIVE_CONFLICT_MESSAGE);
  });

  await test("2. Concurrent login race (10 simultaneous requests) allows exactly 1 winner", async () => {
    const attempts = await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        req("POST", "/api/auth/voter", {
          body: { secretCode: voterB.secretCode },
          headers: {
            "X-Forwarded-For": `198.51.100.${10 + idx}`,
            "User-Agent": `Browser-${idx}/1.0`,
          },
        })
      )
    );
    const winners = attempts.filter((r) => r.status === 200);
    const conflicts = attempts.filter((r) => r.status === 409);
    assert.equal(winners.length, 1, `Expected exactly 1 winner, got ${winners.length}`);
    assert.equal(conflicts.length, 9, `Expected 9 conflicts, got ${conflicts.length}`);
    for (const c of conflicts) {
      assert.equal(c.json.code, "SESSION_ACTIVE_ON_OTHER_DEVICE");
      assert.equal(c.json.message, SESSION_ACTIVE_CONFLICT_MESSAGE);
    }
  });

  await test("3. Stolen/replayed sessionToken without matching device binding cookie is rejected on ALL endpoints", async () => {
    const login = await req("POST", "/api/auth/voter", { body: { secretCode: voterC.secretCode } });
    assert.equal(login.status, 200);
    const legitToken = login.json.sessionToken;
    const legitCookie = mergeCookies(extractAllCookies(login));
    const wrongDeviceCookie = `${VOTER_DEVICE_COOKIE_NAME}=forged-device-binding-token-1234567890`;

    const endpoints = [
      ["GET", `/api/positions/active?voterId=${voterC.id}`],
      ["GET", "/api/auth/voter/me"],
      ["POST", "/api/ballots/confirm", { voterId: voterC.id }],
      [
        "POST",
        "/api/ballots/submit",
        {
          voterId: voterC.id,
          submissionId: "stolen-sub",
          votes: [{ positionId: `${election.id}:President`, candidateId: candidate.id }],
        },
      ],
      ["POST", "/api/votes", { voterId: voterC.id, electionId: election.id, candidateId: candidate.id }],
      ["POST", "/api/auth/revoke-access", { voterId: voterC.id }],
      ["POST", "/api/auth/voter/logout", {}],
    ];

    for (const [method, urlPath, body] of endpoints) {
      // Missing device binding cookie
      const noCookie = await req(method, urlPath, { token: legitToken, body });
      assert.equal(noCookie.status, 403, `Expected 403 without device cookie on ${method} ${urlPath}`);
      assert.equal(noCookie.json.code, "VOTER_DEVICE_MISMATCH");

      // Wrong device binding cookie
      const wrongCookie = await req(method, urlPath, {
        token: legitToken,
        cookie: wrongDeviceCookie,
        body,
      });
      assert.equal(wrongCookie.status, 403, `Expected 403 with wrong device cookie on ${method} ${urlPath}`);
      assert.equal(wrongCookie.json.code, "VOTER_DEVICE_MISMATCH");
    }

    // Legitimate device MUST still be active after the blocked forced-logout attempt!
    const stillActive = await req("GET", "/api/auth/voter/me", {
      token: legitToken,
      cookie: legitCookie,
    });
    assert.equal(stillActive.status, 200);
    assert.equal(stillActive.json.user.id, voterC.id);

    // Cross-voter session mismatch (voterC session trying to touch voterD) must return 403
    const mismatchPos = await req("GET", `/api/positions/active?voterId=${voterD.id}`, {
      token: legitToken,
      cookie: legitCookie,
    });
    assert.equal(mismatchPos.status, 403);
    assert.equal(mismatchPos.json.code, "VOTER_SESSION_MISMATCH");

    const mismatchVote = await req("POST", "/api/votes", {
      token: legitToken,
      cookie: legitCookie,
      body: { voterId: voterD.id, electionId: election.id, candidateId: candidate.id },
    });
    assert.equal(mismatchVote.status, 403);
    assert.equal(mismatchVote.json.code, "VOTER_SESSION_MISMATCH");

    const mismatchBallot = await req("POST", "/api/ballots/submit", {
      token: legitToken,
      cookie: legitCookie,
      body: {
        voterId: voterD.id,
        submissionId: "cross-voter-sub",
        votes: [{ positionId: `${election.id}:President`, candidateId: candidate.id }],
      },
    });
    assert.equal(mismatchBallot.status, 403);
    assert.equal(mismatchBallot.json.code, "VOTER_SESSION_MISMATCH");
  });

  await test("4. Logout invalidates active session and allows login from another device", async () => {
    const dev1 = await req("POST", "/api/auth/voter", { body: { secretCode: voterD.secretCode } });
    assert.equal(dev1.status, 200);
    const dev1Token = dev1.json.sessionToken;
    const dev1Cookie = mergeCookies(extractAllCookies(dev1));

    // Blocked while active on dev1
    assert.equal((await req("POST", "/api/auth/voter", { body: { secretCode: voterD.secretCode } })).status, 409);

    // Logout from dev1
    const logoutRes = await req("POST", "/api/auth/voter/logout", { token: dev1Token, cookie: dev1Cookie });
    assert.equal(logoutRes.status, 200);

    // Old dev1 credentials are immediately rejected
    assert.equal(
      (await req("GET", "/api/auth/voter/me", { token: dev1Token, cookie: dev1Cookie })).status,
      401
    );

    // Second device can now sign in cleanly
    const dev2 = await req("POST", "/api/auth/voter", { body: { secretCode: voterD.secretCode } });
    assert.equal(dev2.status, 200);
    assert.notEqual(dev2.json.sessionToken, dev1Token);
  });

  await test("5. Session expiration rejects requests and safely allows single atomic reclaim", async () => {
    const dev1 = await req("POST", "/api/auth/voter", { body: { secretCode: voterE.secretCode } });
    assert.equal(dev1.status, 200);
    const dev1Token = dev1.json.sessionToken;
    const dev1Cookie = mergeCookies(extractAllCookies(dev1));

    // Force session expiration in DB
    await prisma.voterSession.update({
      where: { voterId: voterE.id },
      data: { expiresAt: new Date(Date.now() - 5_000) },
    });

    const expiredMe = await req("GET", "/api/auth/voter/me", { token: dev1Token, cookie: dev1Cookie });
    assert.equal(expiredMe.status, 401);
    assert.equal(expiredMe.json.code, "VOTER_SESSION_EXPIRED");

    // Re-seed an expired session and fire 6 concurrent reclaim logins -> exactly 1 wins!
    const dev1Again = await req("POST", "/api/auth/voter", { body: { secretCode: voterE.secretCode } });
    assert.equal(dev1Again.status, 200);
    await prisma.voterSession.update({
      where: { voterId: voterE.id },
      data: { expiresAt: new Date(Date.now() - 5_000) },
    });

    const reclaims = await Promise.all(
      Array.from({ length: 6 }, () => req("POST", "/api/auth/voter", { body: { secretCode: voterE.secretCode } }))
    );
    assert.equal(reclaims.filter((r) => r.status === 200).length, 1);
    assert.equal(reclaims.filter((r) => r.status === 409).length, 5);
  });

  await test("6. Completing voting revokes secret code & invalidates all sessions; idempotent post-commit confirm works", async () => {
    const login = await req("POST", "/api/auth/voter", { body: { secretCode: voterF.secretCode } });
    assert.equal(login.status, 200);
    const token = login.json.sessionToken;
    const cookie = mergeCookies(extractAllCookies(login));

    const submit = await req("POST", "/api/ballots/submit", {
      token,
      cookie,
      body: {
        voterId: voterF.id,
        submissionId: "single-dev-final-1",
        revokeAfterSubmit: true,
        votes: [{ positionId: `${election.id}:President`, candidateId: candidate.id }],
      },
    });
    assert.equal(submit.status, 201);
    assert.equal(submit.json.confirmationStatus, "recorded");

    // All sessions deleted in DB
    const remainingSessions = await prisma.voterSession.findMany({ where: { voterId: voterF.id } });
    assert.equal(remainingSessions.length, 0);

    // Old session immediately rejected
    assert.equal((await req("GET", "/api/auth/voter/me", { token, cookie })).status, 401);
    // Secret code retired and cannot sign in again
    assert.equal((await req("POST", "/api/auth/voter", { body: { secretCode: voterF.secretCode } })).status, 401);

    // Post-commit confirmation check with exact matching submissionId still succeeds (read-only)
    const confirmOk = await req("POST", "/api/ballots/confirm", {
      body: { voterId: voterF.id, submissionId: "single-dev-final-1" },
    });
    assert.equal(confirmOk.status, 200);
    assert.equal(confirmOk.json.confirmationStatus, "recorded");

    // Idempotent replay with exact matching submissionId still returns 200
    const replayOk = await req("POST", "/api/ballots/submit", {
      body: {
        voterId: voterF.id,
        submissionId: "single-dev-final-1",
        votes: [{ positionId: `${election.id}:President`, candidateId: candidate.id }],
      },
    });
    assert.equal(replayOk.status, 200);
    assert.equal(replayOk.json.alreadyRecorded, true);

    // Wrong submissionId without session is rejected
    const confirmBad = await req("POST", "/api/ballots/confirm", {
      body: { voterId: voterF.id, submissionId: "wrong-submission-id" },
    });
    assert.equal(confirmBad.status, 401);
  });

  await test("7. Admin revocation, code regeneration, status downgrade, and deletion invalidate sessions", async () => {
    // a) Admin revoke-session endpoint (without rotating code)
    const gLogin = await req("POST", "/api/auth/voter", { body: { secretCode: voterG.secretCode } });
    assert.equal(gLogin.status, 200);
    const gToken = gLogin.json.sessionToken;
    const gCookie = mergeCookies(extractAllCookies(gLogin));

    const votersList = await req("GET", "/api/voters", { token: superToken });
    assert.equal(votersList.status, 200);
    const gRow = votersList.json.find((v) => v.id === voterG.id);
    assert.equal(gRow.hasActiveSession, true);
    assert.equal(gRow.tokenHash, undefined);
    assert.equal(gRow.deviceBindingHash, undefined);

    const revRes = await req("POST", `/api/voters/${voterG.id}/revoke-session`, { token: superToken });
    assert.equal(revRes.status, 200);
    assert.equal(revRes.json.revoked, 1);
    assert.equal((await req("GET", "/api/auth/voter/me", { token: gToken, cookie: gCookie })).status, 401);
    // Secret code still works after admin recovery
    assert.equal((await req("POST", "/api/auth/voter", { body: { secretCode: voterG.secretCode } })).status, 200);

    // b) Code regeneration invalidates active session
    const hLogin = await req("POST", "/api/auth/voter", { body: { secretCode: voterH.secretCode } });
    assert.equal(hLogin.status, 200);
    const regen = await req("PATCH", `/api/voters/${voterH.id}/regenerate`, { token: superToken });
    assert.equal(regen.status, 200);
    assert.equal(regen.json.hasActiveSession, false);
    assert.equal(
      (
        await req("GET", "/api/auth/voter/me", {
          token: hLogin.json.sessionToken,
          cookie: mergeCookies(extractAllCookies(hLogin)),
        })
      ).status,
      401
    );

    // c) Downgrading status to Pending invalidates active session
    const iLogin = await req("POST", "/api/auth/voter", { body: { secretCode: voterI.secretCode } });
    assert.equal(iLogin.status, 200);
    const patchPending = await req("PATCH", `/api/voters/${voterI.id}`, {
      token: superToken,
      body: { status: "Pending" },
    });
    assert.equal(patchPending.status, 200);
    assert.equal(
      (
        await req("GET", "/api/auth/voter/me", {
          token: iLogin.json.sessionToken,
          cookie: mergeCookies(extractAllCookies(iLogin)),
        })
      ).status,
      401
    );

    // d) Deleting voter cascades and deletes session
    const jLogin = await req("POST", "/api/auth/voter", { body: { secretCode: voterJ.secretCode } });
    assert.equal(jLogin.status, 200);
    const delRes = await req("DELETE", `/api/voters/${voterJ.id}`, { token: superToken });
    assert.equal(delRes.status, 204);
    assert.equal((await prisma.voterSession.findMany({ where: { voterId: voterJ.id } })).length, 0);
  });

  await test("8. Works cleanly alongside optional Registered Device Restriction and rejects NoSQL operators", async () => {
    // NoSQL operator injection rejected
    const inj = await req("POST", "/api/auth/voter", { body: { secretCode: { $gt: "" } } });
    assert.equal(inj.status, 401);

    // Enable Registered Device Restriction and enroll 2 booths
    assert.equal(
      (await req("PUT", "/api/settings", { token: superToken, body: { deviceRestrictionEnabled: true } })).status,
      200
    );
    const booth1 = await req("POST", "/api/devices", {
      token: superToken,
      body: { name: "Booth 1", autoApproveOnEnroll: true },
    });
    const booth2 = await req("POST", "/api/devices", {
      token: superToken,
      body: { name: "Booth 2", autoApproveOnEnroll: true },
    });
    const enroll1 = await req("POST", "/api/devices/enroll", { body: { code: booth1.json.enrollmentCode } });
    const enroll2 = await req("POST", "/api/devices/enroll", { body: { code: booth2.json.enrollmentCode } });
    const booth1Cookie = extractAllCookies(enroll1).find((c) => c.startsWith(`${DEVICE_COOKIE_NAME}=`));
    const booth2Cookie = extractAllCookies(enroll2).find((c) => c.startsWith(`${DEVICE_COOKIE_NAME}=`));

    const voterK = await makeVoter("1011");
    const kLogin1 = await req("POST", "/api/auth/voter", {
      cookie: booth1Cookie,
      body: { secretCode: voterK.secretCode },
    });
    assert.equal(kLogin1.status, 200);

    // Even a DIFFERENT authorized polling booth cannot steal an active voter session!
    const kLogin2 = await req("POST", "/api/auth/voter", {
      cookie: booth2Cookie,
      body: { secretCode: voterK.secretCode },
    });
    assert.equal(kLogin2.status, 409);
    assert.equal(kLogin2.json.message, SESSION_ACTIVE_CONFLICT_MESSAGE);

    // Trying to use voterK's session cookie from Booth 2 is rejected because deviceId doesn't match Booth 1
    const voterKSessionOnly = extractAllCookies(kLogin1).join("; ");
    const crossBooth = await req("GET", "/api/auth/voter/me", {
      token: kLogin1.json.sessionToken,
      cookie: mergeCookies(booth2Cookie, voterKSessionOnly),
    });
    assert.equal(crossBooth.status, 403);
    assert.equal(crossBooth.json.code, "VOTER_DEVICE_MISMATCH");

    // Disable device restriction back to default
    assert.equal(
      (await req("PUT", "/api/settings", { token: superToken, body: { deviceRestrictionEnabled: false } })).status,
      200
    );
  });

  await flushAuditLogs();
  const auditLogs = await prisma.auditLog.findMany({});
  assert.ok(auditLogs.some((l) => l.event === "Security: Duplicate voter login blocked"));
  assert.ok(auditLogs.some((l) => l.event === "Security: Unauthorized voter logout attempt"));
  assert.ok(auditLogs.some((l) => l.event === "Admin revoked voter session"));

  console.log(`\nALL ${passed} SINGLE-DEVICE VOTER SESSION TESTS PASSED!`);
} catch (err) {
  console.error("TEST FAILED:", err);
  process.exitCode = 1;
} finally {
  server.close();
  process.exit(process.exitCode || 0);
}
