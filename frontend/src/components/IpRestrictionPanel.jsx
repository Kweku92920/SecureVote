import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  Globe,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { useConfirm } from "../context/ConfirmContext";
import { Badge, Button, Card, FieldError, Input, Label } from "./ui";

const TYPE_LABELS = {
  ipv4: "IPv4",
  ipv6: "IPv6",
  "ipv4-cidr": "IPv4 CIDR",
  "ipv6-cidr": "IPv6 CIDR",
};

const isValidIpv4 = (addr) => {
  const parts = addr.split(".");
  if (parts.length !== 4) return false;
  return parts.every((p) => /^(?:0|[1-9]\d{0,2})$/.test(p) && Number(p) >= 0 && Number(p) <= 255);
};

const isValidIpv6 = (addr) => {
  if (addr.includes("%") || !addr.includes(":")) return false;
  let working = addr.toLowerCase();
  const lastColon = working.lastIndexOf(":");
  if (lastColon !== -1 && working.slice(lastColon + 1).includes(".")) {
    if (!isValidIpv4(working.slice(lastColon + 1))) return false;
    working = `${working.slice(0, lastColon + 1)}0:0`;
  }
  const dbl = working.split("::");
  if (dbl.length > 2) return false;
  let groups;
  if (dbl.length === 2) {
    const left = dbl[0] ? dbl[0].split(":") : [];
    const right = dbl[1] ? dbl[1].split(":") : [];
    if (left.length + right.length >= 8) return false;
    groups = [...left, ...right];
  } else {
    groups = working.split(":");
    if (groups.length !== 8) return false;
  }
  return groups.every((g) => /^[0-9a-f]{1,4}$/.test(g));
};

const validateIpRuleClient = (raw) => {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "Enter an IP address or CIDR range.";
  if (/\s/.test(trimmed)) return "IP address or CIDR range cannot contain spaces.";
  if (trimmed.includes("*")) return "Wildcards are not supported. Use a valid IP or CIDR range.";
  if (trimmed.includes("%")) return "IPv6 zone identifiers are not supported.";

  const slashParts = trimmed.split("/");
  if (slashParts.length > 2) {
    return "Invalid CIDR notation. Use a single '/' followed by a prefix length.";
  }

  const addr = slashParts[0];
  const v4 = isValidIpv4(addr);
  const v6 = !v4 && isValidIpv6(addr);
  if (!v4 && !v6) {
    return "Enter a valid IPv4 address (e.g. 203.0.113.10), IPv6 address (e.g. 2001:db8::1), or CIDR range (e.g. 10.0.0.0/24).";
  }

  if (slashParts.length === 2) {
    const prefixRaw = slashParts[1];
    const maxBits = v4 ? 32 : 128;
    if (!/^(?:0|[1-9]\d{0,2})$/.test(prefixRaw) || Number(prefixRaw) > maxBits) {
      return `CIDR prefix for ${v4 ? "IPv4" : "IPv6"} must be a whole number from 0 to ${maxBits}.`;
    }
  }
  return "";
};

const IpRestrictionPanel = ({
  enabled,
  allowedIps = [],
  clientIp = "",
  trustProxyMode = "",
  warning = null,
  canManage = false,
  saving = false,
  onToggleEnabled,
  onSaveRules,
}) => {
  const confirm = useConfirm();
  const [valueInput, setValueInput] = useState("");
  const [labelInput, setLabelInput] = useState("");
  const [entryEnabled, setEntryEnabled] = useState(true);
  const [editingId, setEditingId] = useState(null);
  const [formError, setFormError] = useState("");

  const activeCount = useMemo(
    () => allowedIps.filter((item) => item?.enabled !== false).length,
    [allowedIps]
  );

  const hasPermitsAllRule = useMemo(
    () => allowedIps.some((item) => item?.enabled !== false && (item?.permitsAll || /\/0$/.test(String(item?.value || "")))),
    [allowedIps]
  );

  const currentIpAlreadyAdded = useMemo(() => {
    if (!clientIp || clientIp === "unknown") return true;
    const normalized = clientIp.toLowerCase();
    return allowedIps.some((item) => String(item?.value || "").toLowerCase() === normalized);
  }, [allowedIps, clientIp]);

  const showEmptyWarning = Boolean(enabled && (activeCount === 0 || warning));

  const resetForm = () => {
    setValueInput("");
    setLabelInput("");
    setEntryEnabled(true);
    setEditingId(null);
    setFormError("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!canManage || saving) return;

    const trimmedValue = valueInput.trim();
    const validationErr = validateIpRuleClient(trimmedValue);
    if (validationErr) {
      setFormError(validationErr);
      return;
    }

    const trimmedLabel = labelInput.trim().slice(0, 80);
    let nextRules;
    if (editingId) {
      nextRules = allowedIps.map((item) =>
        item.id === editingId
          ? { ...item, value: trimmedValue, label: trimmedLabel, enabled: entryEnabled }
          : item
      );
    } else {
      nextRules = [
        ...allowedIps,
        {
          value: trimmedValue,
          label: trimmedLabel,
          enabled: entryEnabled,
        },
      ];
    }

    setFormError("");
    const result = await onSaveRules(nextRules, editingId ? "IP rule updated." : "IP rule added.");
    if (result?.ok) {
      resetForm();
    } else if (result?.error) {
      setFormError(result.error);
    }
  };

  const handleStartEdit = (rule) => {
    setEditingId(rule.id);
    setValueInput(rule.value || "");
    setLabelInput(rule.label || "");
    setEntryEnabled(rule.enabled !== false);
    setFormError("");
  };

  const handleToggleRuleStatus = async (rule) => {
    if (!canManage || saving) return;
    const nextRules = allowedIps.map((item) =>
      item.id === rule.id ? { ...item, enabled: !(item.enabled !== false) } : item
    );
    await onSaveRules(
      nextRules,
      rule.enabled !== false ? `${rule.value} disabled.` : `${rule.value} enabled.`
    );
  };

  const handleDeleteRule = async (rule) => {
    if (!canManage || saving) return;
    const confirmed = await confirm({
      title: "Remove authorized IP?",
      message: `Remove "${rule.value}"${rule.label ? ` (${rule.label})` : ""} from the allowed list? Voters from this address or range will be blocked immediately if IP restriction is enabled.`,
      confirmText: "Remove",
      cancelText: "Cancel",
    });
    if (!confirmed) return;

    const nextRules = allowedIps.filter((item) => item.id !== rule.id);
    const result = await onSaveRules(nextRules, `${rule.value} removed.`);
    if (result?.ok && editingId === rule.id) {
      resetForm();
    }
  };

  const handleAddMyIp = async () => {
    if (!canManage || saving || !clientIp || clientIp === "unknown") return;
    const err = validateIpRuleClient(clientIp);
    if (err) {
      setFormError(err);
      return;
    }
    const nextRules = [
      ...allowedIps,
      {
        value: clientIp,
        label: "Administrator current IP",
        enabled: true,
      },
    ];
    const result = await onSaveRules(nextRules, `Added your current IP (${clientIp}).`);
    if (result?.error) {
      setFormError(result.error);
    }
  };

  const statusTone = !enabled ? "neutral" : activeCount === 0 ? "danger" : "success";
  const statusText = !enabled
    ? "Disabled"
    : activeCount === 0
      ? "Blocking all voters"
      : `${activeCount} active rule${activeCount === 1 ? "" : "s"}`;

  return (
    <Card className="overflow-hidden">
      {/* Header & Enable/Disable Toggle */}
      <div className="px-4 sm:px-5 py-4 border-b border-[var(--sv-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <span
            className={`w-10 h-10 rounded-[12px] flex items-center justify-center shrink-0 ${
              enabled
                ? activeCount === 0
                  ? "bg-[var(--sv-danger-soft)] text-[var(--sv-danger-text)]"
                  : "bg-emerald-500/12 dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400"
                : "bg-[var(--sv-surface-subtle)] text-[var(--sv-text-muted)]"
            }`}
          >
            <ShieldCheck className="w-5 h-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[15px] font-semibold text-[var(--sv-text)]">
                IP restriction
              </h2>
              <Badge tone={statusTone}>{statusText}</Badge>
            </div>
            <p className="text-[12.5px] text-[var(--sv-text-muted)] mt-0.5 leading-relaxed">
              Restrict voter sign-in, ballot access, and vote submission to approved IPv4, IPv6, or CIDR network ranges. Administrators can always access the console.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 self-start sm:self-center shrink-0">
          <span className="text-[12.5px] font-medium text-[var(--sv-text-secondary)]">
            {enabled ? "Enabled" : "Disabled"}
          </span>
          <button
            id="pref-ip-restriction"
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-label="Enable IP restriction"
            disabled={!canManage || saving}
            onClick={() => canManage && !saving && onToggleEnabled()}
            className={`relative w-10 h-5.5 rounded-full shrink-0 transition-colors duration-150 disabled:opacity-50 ${
              enabled ? "bg-[var(--sv-success)]" : "bg-[var(--sv-border-strong)]"
            }`}
          >
            <span
              aria-hidden="true"
              className={`absolute top-0.5 left-0.5 w-4.5 h-4.5 rounded-full bg-white transition-transform duration-150 ${
                enabled ? "translate-x-[18px]" : "translate-x-0"
              }`}
            />
          </button>
        </div>
      </div>

      <div className="p-4 sm:p-5 space-y-5">
        {/* Empty / misconfigured fail-safe warning */}
        {showEmptyWarning && (
          <div
            role="alert"
            className="p-3.5 rounded-[12px] border border-[var(--sv-danger-border)] bg-[var(--sv-danger-soft)] flex items-start gap-3"
          >
            <AlertTriangle
              className="w-4.5 h-4.5 text-[var(--sv-danger-text)] shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div className="space-y-0.5 text-[13px] text-[var(--sv-danger-text)]">
              <p className="font-semibold">No active authorized IP addresses configured</p>
              <p className="leading-relaxed opacity-90">
                {warning ||
                  "IP restriction is enabled, but no active authorized IP addresses or network ranges are configured. All voter access is currently blocked until at least one valid IP or CIDR range is added and enabled."}
              </p>
            </div>
          </div>
        )}

        {/* /0 wide-open CIDR caution */}
        {enabled && hasPermitsAllRule && (
          <div className="p-3.5 rounded-[12px] border border-amber-300/60 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 flex items-start gap-3">
            <AlertTriangle
              className="w-4.5 h-4.5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <p className="text-[12.5px] text-amber-800 dark:text-amber-200 leading-relaxed">
              An active rule uses a <span className="font-mono font-semibold">/0</span> prefix, which matches all IP addresses of that protocol. Use a narrower CIDR range for actual network restriction.
            </p>
          </div>
        )}

        {/* Detected IP & Quick Add */}
        {clientIp && (
          <div className="px-3.5 py-2.5 rounded-[10px] border border-[var(--sv-border)] bg-[var(--sv-surface-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 min-w-0 text-[12.5px]">
              <Globe className="w-4 h-4 text-[var(--sv-text-muted)] shrink-0" aria-hidden="true" />
              <span className="text-[var(--sv-text-secondary)]">Your detected IP:</span>
              <span className="font-mono font-semibold text-[var(--sv-text)] truncate">{clientIp}</span>
              {trustProxyMode && (
                <span className="hidden md:inline text-[11.5px] text-[var(--sv-text-muted)]">
                  ({trustProxyMode})
                </span>
              )}
            </div>
            {canManage && !currentIpAlreadyAdded && clientIp !== "unknown" && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={saving}
                onClick={handleAddMyIp}
                className="self-start sm:self-auto shrink-0"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Add my IP
              </Button>
            )}
          </div>
        )}

        {/* Add / Edit Rule Form */}
        {canManage ? (
          <form
            onSubmit={handleSubmit}
            noValidate
            className="p-4 rounded-[12px] border border-[var(--sv-border)] bg-[var(--sv-bg)] space-y-3.5"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-[13px] font-semibold text-[var(--sv-text)]">
                {editingId ? "Edit authorized IP rule" : "Add authorized IP or CIDR range"}
              </p>
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--sv-text-muted)] hover:text-[var(--sv-text)]"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                  Cancel edit
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-6">
                <Label htmlFor="ip-rule-value">IP address or CIDR range</Label>
                <Input
                  id="ip-rule-value"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="203.0.113.10 or 10.0.0.0/24 or 2001:db8::/32"
                  value={valueInput}
                  invalid={Boolean(formError)}
                  onChange={(e) => {
                    setValueInput(e.target.value);
                    if (formError) setFormError("");
                  }}
                  className="font-mono text-[13px]"
                />
              </div>
              <div className="sm:col-span-6">
                <Label htmlFor="ip-rule-label">Label (optional)</Label>
                <Input
                  id="ip-rule-label"
                  type="text"
                  maxLength={80}
                  placeholder="e.g. Main campus Wi-Fi"
                  value={labelInput}
                  onChange={(e) => setLabelInput(e.target.value)}
                />
              </div>
            </div>

            {formError && <FieldError className="mt-0">{formError}</FieldError>}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-0.5">
              <label className="inline-flex items-center gap-2 text-[12.5px] font-medium text-[var(--sv-text-secondary)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={entryEnabled}
                  onChange={(e) => setEntryEnabled(e.target.checked)}
                  className="rounded border-[var(--sv-border-strong)] accent-indigo-600 w-4 h-4"
                />
                Rule active immediately
              </label>

              <div className="flex items-center gap-2">
                {editingId && (
                  <Button type="button" variant="secondary" size="sm" onClick={resetForm} disabled={saving}>
                    Cancel
                  </Button>
                )}
                <Button type="submit" size="sm" loading={saving}>
                  {editingId ? (
                    <>
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      Save changes
                    </>
                  ) : (
                    <>
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      Add IP rule
                    </>
                  )}
                </Button>
              </div>
            </div>
          </form>
        ) : (
          <p className="text-[12.5px] text-[var(--sv-text-muted)]">
            You have view-only access. Updating IP restrictions requires the{" "}
            <span className="font-mono">settings:manage</span> permission.
          </p>
        )}

        {/* Allowed IP List */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[13px] font-semibold text-[var(--sv-text)]">
              Authorized IP addresses & networks ({allowedIps.length})
            </h3>
            <span className="text-[12px] text-[var(--sv-text-muted)] tabular-nums">
              {activeCount} active · {allowedIps.length - activeCount} disabled
            </span>
          </div>

          {allowedIps.length === 0 ? (
            <div className="rounded-[12px] border border-dashed border-[var(--sv-border-strong)] px-4 py-7 text-center">
              <p className="text-[13px] font-medium text-[var(--sv-text-secondary)]">
                No authorized IP addresses or CIDR ranges configured.
              </p>
              <p className="text-[12px] text-[var(--sv-text-muted)] mt-1">
                {enabled
                  ? "Add an IPv4 address, IPv6 address, or CIDR range above to allow voters to connect."
                  : "When IP restriction is disabled, voters can connect from any IP address."}
              </p>
            </div>
          ) : (
            <div className="rounded-[12px] border border-[var(--sv-border)] divide-y divide-[var(--sv-border)] overflow-hidden bg-[var(--sv-surface)]">
              {allowedIps.map((rule) => {
                const isRuleActive = rule.enabled !== false;
                return (
                  <div
                    key={rule.id}
                    className={`px-3.5 sm:px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      editingId === rule.id ? "bg-indigo-50/50 dark:bg-indigo-500/10" : ""
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`font-mono text-[13.5px] font-semibold break-all ${
                            isRuleActive ? "text-[var(--sv-text)]" : "text-[var(--sv-text-muted)] line-through"
                          }`}
                        >
                          {rule.value}
                        </span>
                        <Badge tone={isRuleActive ? "success" : "neutral"}>
                          {isRuleActive ? "Active" : "Disabled"}
                        </Badge>
                        {rule.type && (
                          <Badge tone="accent">{TYPE_LABELS[rule.type] || rule.type}</Badge>
                        )}
                      </div>
                      {rule.label && (
                        <p className="text-[12.5px] text-[var(--sv-text-muted)] truncate">
                          {rule.label}
                        </p>
                      )}
                    </div>

                    {canManage && (
                      <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={isRuleActive}
                          aria-label={`${isRuleActive ? "Disable" : "Enable"} ${rule.value}`}
                          disabled={saving}
                          onClick={() => handleToggleRuleStatus(rule)}
                          className={`relative w-9 h-5 rounded-full shrink-0 transition-colors duration-150 disabled:opacity-50 ${
                            isRuleActive ? "bg-[var(--sv-success)]" : "bg-[var(--sv-border-strong)]"
                          }`}
                        >
                          <span
                            aria-hidden="true"
                            className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform duration-150 ${
                              isRuleActive ? "translate-x-[16px]" : "translate-x-0"
                            }`}
                          />
                        </button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          disabled={saving}
                          onClick={() => handleStartEdit(rule)}
                          title="Edit IP rule"
                          aria-label={`Edit ${rule.value}`}
                          className="h-8 w-8"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="dangerGhost"
                          size="icon"
                          disabled={saving}
                          onClick={() => handleDeleteRule(rule)}
                          title="Remove IP rule"
                          aria-label={`Remove ${rule.value}`}
                          className="h-8 w-8"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </Card>
  );
};

export default IpRestrictionPanel;
