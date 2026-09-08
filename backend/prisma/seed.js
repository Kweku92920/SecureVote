import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "./src/authService.js";

const prisma = new PrismaClient();

const candidates = {
  presidential: [
    { name: "John Mahama", position: "President", party: "NDC", color: "bg-emerald-600", photoUrl: "https://placehold.co/160x160?text=JM" },
    { name: "Dr. Mahamudu Bawumia", position: "President", party: "NPP", color: "bg-blue-600", photoUrl: "https://placehold.co/160x160?text=MB" },
    { name: "Alan Kyerematen", position: "President", party: "Independent", color: "bg-amber-500", photoUrl: "https://placehold.co/160x160?text=AK" },
  ],
  council: [
    { name: "Chief Nana Kwesi", position: "District 1 Council Member", party: "Independent", color: "bg-purple-600", photoUrl: "https://placehold.co/160x160?text=NK" },
    { name: "Ama Serwaa", position: "District 1 Council Member", party: "CPP", color: "bg-red-600", photoUrl: "https://placehold.co/160x160?text=AS" },
  ],
};

const admins = [
  { name: "Election Administrator", username: "system_admin", role: "Super Admin" },
  { name: "Viewer User", username: "viewer", role: "Viewer" },
];

const voters = [
  { name: "Sarah Johnson", phone: "0712345678", secretCode: "VOT-7X9K-2M4P", status: "Verified" },
  { name: "Michael Chen", phone: "0723456789", secretCode: "VOT-3N8R-5T2W", status: "Verified" },
  { name: "Emily Rodriguez", phone: "0734567890", secretCode: "VOT-9L1Q-6V4X", status: "Pending" },
  { name: "James Wilson", phone: "0745678901", secretCode: "VOT-2F5B-8H3D", status: "Verified" },
  { name: "Aisha Patel", phone: "0756789012", secretCode: "VOT-6C4E-1A9J", status: "Verified" },
];

const elections = [
  {
    title: "2024 Presidential Election",
    description: "National presidential election to select the next leader of the country.",
    startTime: new Date("2024-11-05T08:00:00.000Z"),
    endTime: new Date("2024-11-05T18:00:00.000Z"),
    status: "active",
    maxVotes: 1,
    allowWriteIn: false,
    candidates: [],
    candidateRows: candidates.presidential,
  },
  {
    title: "City Council Elections 2024",
    description: "Local city council member elections for districts 1 through 5.",
    startTime: new Date("2024-11-12T08:00:00.000Z"),
    endTime: new Date("2024-11-12T18:00:00.000Z"),
    status: "active",
    maxVotes: 1,
    allowWriteIn: false,
    candidates: [],
    candidateRows: candidates.council,
  },
  {
    title: "School Board Election",
    description: "Election for school board members to oversee educational policies and budget allocations.",
    startTime: new Date("2024-09-15T08:00:00.000Z"),
    endTime: new Date("2024-09-15T18:00:00.000Z"),
    status: "ended",
    maxVotes: 1,
    allowWriteIn: false,
    candidates: [],
    candidateRows: [
      { name: "Grace Mensah", position: "School Board Member", party: "Education First", color: "bg-emerald-600", photoUrl: "https://placehold.co/160x160?text=GM" },
      { name: "Kojo Adams", position: "School Board Member", party: "Community Voice", color: "bg-blue-600", photoUrl: "https://placehold.co/160x160?text=KA" },
    ],
  },
];

async function main() {
  await prisma.vote.deleteMany();
  await prisma.candidate.deleteMany();
  await prisma.auditLog.deleteMany();
  await prisma.admin.deleteMany();
  await prisma.election.deleteMany();
  await prisma.voter.deleteMany();

  await prisma.setting.upsert({ where: { singleton: "system" }, update: {}, create: {} });

  for (const admin of admins) {
    const password = admin.username === "viewer" ? "viewer123" : "admin123";
    const data = { ...admin, password: hashPassword(password) };
    await prisma.admin.upsert({
      where: { username: admin.username },
      update: data,
      create: data,
    });
  }

  for (const voter of voters) {
    await prisma.voter.upsert({
      where: { secretCode: voter.secretCode },
      update: voter,
      create: voter,
    });
  }

  for (const election of elections) {
    const { candidateRows, ...electionData } = election;
    const existing = await prisma.election.findFirst({ where: { title: election.title } });
    let saved;
    if (existing) {
      saved = await prisma.election.update({ where: { id: existing.id }, data: electionData });
    } else {
      saved = await prisma.election.create({ data: electionData });
    }
    for (const candidate of candidateRows) {
      await prisma.candidate.create({
        data: {
          ...candidate,
          electionId: saved.id,
        },
      });
    }
  }

  await prisma.auditLog.create({
    data: { event: "Seeded system", details: "Demo voters, elections, and settings are ready" },
  });
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
