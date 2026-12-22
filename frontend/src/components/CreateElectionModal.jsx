import React, { useState } from "react";
import { Button, Drawer, FieldError, Input, Label, Textarea } from "./ui";

const initialState = {
  title: "",
  description: "",
  startTime: "",
  endTime: "",
  maxVotes: "1",
  allowWriteIn: false,
};

const CreateElectionModal = ({ isOpen, onClose, onCreate }) => {
  const [formData, setFormData] = useState(initialState);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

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
    setError("");
    setSubmitting(true);
    try {
      await onCreate(formData);
      setFormData(initialState);
      onClose?.();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Drawer
      open={isOpen}
      onClose={handleClose}
      title="Create election"
      description="Configure schedule, ballot limits, and voting rules. New elections start as Draft."
      footer={
        <>
          <Button variant="secondary" onClick={handleClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" form="create-election-form" loading={submitting}>
            Create election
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
            onChange={(e) => setFormData({ ...formData, title: e.target.value })}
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

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <Label htmlFor="election-start">Start time</Label>
            <Input
              id="election-start"
              type="datetime-local"
              value={formData.startTime}
              onChange={(e) => setFormData({ ...formData, startTime: e.target.value })}
              className="tabular-nums text-[13px]"
            />
          </div>
          <div>
            <Label htmlFor="election-end">End time</Label>
            <Input
              id="election-end"
              type="datetime-local"
              value={formData.endTime}
              onChange={(e) => setFormData({ ...formData, endTime: e.target.value })}
              className="tabular-nums text-[13px]"
            />
          </div>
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

        <label className="flex items-start gap-3 p-3.5 rounded-[var(--sv-radius-md)] border border-[var(--sv-border)] bg-[var(--sv-surface-hover)] cursor-pointer select-none">
          <input
            type="checkbox"
            checked={formData.allowWriteIn}
            onChange={(e) => setFormData({ ...formData, allowWriteIn: e.target.checked })}
            className="mt-0.5 w-4 h-4 rounded-[4px] border-[var(--sv-border-strong)] accent-[var(--sv-primary)]"
          />
          <span className="space-y-0.5">
            <span className="block text-[13.5px] font-medium text-[var(--sv-text)]">
              Allow write-in candidates
            </span>
            <span className="block text-[12.5px] text-[var(--sv-text-muted)]">
              Permit voters to nominate unlisted candidates on their ballot.
            </span>
          </span>
        </label>
      </form>
    </Drawer>
  );
};

export default CreateElectionModal;
