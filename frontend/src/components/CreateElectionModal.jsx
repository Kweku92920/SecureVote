import React, { useEffect, useMemo, useState } from "react";
import { Lock } from "lucide-react";
import { Button, Drawer, FieldError, Input, Label, Textarea } from "./ui";

const initialState = {
  title: "",
  description: "",
  startTime: "",
  endTime: "",
  maxVotes: "1",
};

const toDateTimeLocal = (value) => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

const localInputToIso = (value) => {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
};

const getLocalTimezoneLabel = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "local time";
  } catch {
    return "local time";
  }
};

const CreateElectionModal = ({
  isOpen,
  onClose,
  onCreate,
  initialElection = null,
  onUpdate,
  isSuperAdmin = false,
}) => {
  const isEditing = Boolean(initialElection);
  const [formData, setFormData] = useState(initialState);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [referenceNowMs, setReferenceNowMs] = useState(0);

  const timezoneLabel = useMemo(() => getLocalTimezoneLabel(), []);
  const endTimeLocked = isEditing && !isSuperAdmin;

  useEffect(() => {
    if (!isOpen) return;
    setError("");
    setReferenceNowMs(Date.now());
    if (initialElection) {
      setFormData({
        title: initialElection.title || "",
        description:
          initialElection.description === "No description provided."
            ? ""
            : initialElection.description || "",
        startTime: toDateTimeLocal(initialElection.startTime),
        endTime: toDateTimeLocal(initialElection.endTime),
        maxVotes: String(initialElection.maxVotes ?? 1),
      });
    } else {
      setFormData(initialState);
    }
  }, [isOpen, initialElection]);

  const endTimeHint = useMemo(() => {
    if (endTimeLocked) {
      return "Only the Super Admin can extend an election's end date and time.";
    }
    if (!isEditing || !formData.endTime || !referenceNowMs) {
      return `Times are saved in UTC from your local timezone (${timezoneLabel}).`;
    }
    const parsedEnd = new Date(formData.endTime);
    if (Number.isNaN(parsedEnd.getTime())) return "";
    if (initialElection?.status === "ended" && parsedEnd.getTime() > referenceNowMs) {
      return "Saving a future end time will automatically reopen this election and resume voting.";
    }
    if (
      (initialElection?.status === "active" || initialElection?.status === "paused") &&
      parsedEnd.getTime() <= referenceNowMs
    ) {
      return "Saving a past end time will immediately close this election and stop voting.";
    }
    return `Times are saved in UTC from your local timezone (${timezoneLabel}).`;
  }, [endTimeLocked, isEditing, formData.endTime, initialElection?.status, timezoneLabel, referenceNowMs]);

  const handleClose = () => {
    setError("");
    onClose?.();
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formData.title.trim()) {
      setError("Election title is required.");
      return;
    }

    const startIso = formData.startTime ? localInputToIso(formData.startTime) : null;
    const endIso = formData.endTime ? localInputToIso(formData.endTime) : null;

    if (formData.startTime && !startIso) {
      setError("Please enter a valid start date and time.");
      return;
    }
    if (formData.endTime && !endIso) {
      setError("Please enter a valid end date and time.");
      return;
    }
    if (startIso && endIso && new Date(endIso).getTime() <= new Date(startIso).getTime()) {
      setError("Election end date and time must be after the start date and time.");
      return;
    }

    const payload = {
      title: formData.title.trim(),
      description: formData.description,
      startTime: startIso,
      maxVotes: formData.maxVotes,
      ...(!endTimeLocked ? { endTime: endIso } : {}),
    };

    setError("");
    setSubmitting(true);
    try {
      if (isEditing) {
        await onUpdate?.(initialElection.id, payload);
      } else {
        await onCreate?.(payload);
        setFormData(initialState);
      }
      onClose?.();
    } catch {
      // Error toast is already surfaced by the caller; keep drawer open for correction.
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Drawer
      open={isOpen}
      onClose={handleClose}
      title={isEditing ? "Edit election" : "Create election"}
      description={
        isEditing
          ? isSuperAdmin
            ? "Update election details, schedule, or extend the end date and time."
            : "Update election title, description, start time, and ballot rules."
          : "Configure schedule, ballot limits, and voting rules. New elections start as Draft."
      }
      footer={
        <>
          <Button variant="secondary" onClick={handleClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" form="create-election-form" loading={submitting}>
            {isEditing ? "Save changes" : "Create election"}
          </Button>
        </>
      }
    >
      <form id="create-election-form" onSubmit={handleSubmit} className="space-y-5" noValidate>
        <div>
          <Label htmlFor="election-title">Election title</Label>
          <Input
            id="election-title"
            type="text"
            value={formData.title}
            invalid={Boolean(error)}
            onChange={(e) => {
              setFormData({ ...formData, title: e.target.value });
              if (error) setError("");
            }}
            placeholder="e.g. 2026 Board of Directors Election"
          />
          <FieldError>{error}</FieldError>
        </div>

        <div>
          <Label htmlFor="election-description">Description</Label>
          <Textarea
            id="election-description"
            rows={3}
            value={formData.description}
            onChange={(e) => setFormData({ ...formData, description: e.target.value })}
            placeholder="Outline eligibility, purpose, and voting instructions."
          />
        </div>

        <div className="space-y-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <Label htmlFor="election-start">Start date &amp; time</Label>
              <Input
                id="election-start"
                type="datetime-local"
                value={formData.startTime}
                onChange={(e) => {
                  setFormData({ ...formData, startTime: e.target.value });
                  if (error) setError("");
                }}
                className="tabular-nums text-[13px]"
              />
            </div>
            <div>
              <Label htmlFor="election-end" className="inline-flex items-center gap-1.5">
                <span>End date &amp; time</span>
                {endTimeLocked && <Lock className="w-3 h-3 text-[var(--sv-text-muted)]" aria-hidden="true" />}
              </Label>
              <Input
                id="election-end"
                type="datetime-local"
                value={formData.endTime}
                disabled={endTimeLocked}
                onChange={(e) => {
                  setFormData({ ...formData, endTime: e.target.value });
                  if (error) setError("");
                }}
                className="tabular-nums text-[13px]"
              />
            </div>
          </div>
          {endTimeHint && (
            <p className="text-[12px] text-[var(--sv-text-muted)] leading-relaxed">{endTimeHint}</p>
          )}
        </div>

        <div>
          <Label htmlFor="election-max-votes">Maximum votes per voter</Label>
          <Input
            id="election-max-votes"
            type="number"
            min="1"
            value={formData.maxVotes}
            onChange={(e) => setFormData({ ...formData, maxVotes: e.target.value })}
            className="tabular-nums max-w-[140px]"
          />
        </div>
      </form>
    </Drawer>
  );
};

export default CreateElectionModal;
