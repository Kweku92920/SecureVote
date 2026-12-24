import React, { useEffect, useState } from "react";
import { Info } from "lucide-react";
import { Button, FieldError, Input, Label, Modal, Select } from "./ui";

const AddVoterModal = ({ isOpen, onClose, onAdd, initialVoter = null, onUpdate }) => {
  const isEditing = Boolean(initialVoter);
  const [voterName, setVoterName] = useState("");
  const [voterPhone, setVoterPhone] = useState("");
  const [voterStatus, setVoterStatus] = useState("Verified");
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setErrors({});
    if (initialVoter) {
      setVoterName(initialVoter.name || "");
      setVoterPhone(initialVoter.phone || "");
      setVoterStatus(initialVoter.status === "Pending" ? "Pending" : "Verified");
    } else {
      setVoterName("");
      setVoterPhone("");
      setVoterStatus("Verified");
    }
  }, [isOpen, initialVoter]);

  const handleClose = () => {
    setErrors({});
    onClose?.();
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const nextErrors = {};
    if (!voterName.trim()) nextErrors.name = "Full name is required.";
    if (!voterPhone.trim()) nextErrors.phone = "Phone number is required.";
    if (Object.keys(nextErrors).length) {
      setErrors(nextErrors);
      return;
    }

    setErrors({});
    setSubmitting(true);
    try {
      const payload = {
        name: voterName.trim(),
        phone: voterPhone.trim(),
        status: voterStatus,
      };
      if (isEditing) {
        await onUpdate?.(initialVoter.id, payload);
      } else {
        await onAdd?.(payload);
        setVoterName("");
        setVoterPhone("");
        setVoterStatus("Verified");
      }
      onClose?.();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={isOpen}
      onClose={handleClose}
      title={isEditing ? "Edit voter" : "Add voter"}
      description={
        isEditing
          ? "Update voter name, phone number, or verification status."
          : "Register an eligible voter and issue a unique access code."
      }
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={handleClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" form="add-voter-form" loading={submitting}>
            {isEditing ? "Save changes" : "Create voter"}
          </Button>
        </>
      }
    >
      <form id="add-voter-form" onSubmit={handleSubmit} className="space-y-4" noValidate>
        <div>
          <Label htmlFor="voter-name">Full name</Label>
          <Input
            id="voter-name"
            type="text"
            value={voterName}
            invalid={Boolean(errors.name)}
            onChange={(e) => setVoterName(e.target.value)}
            placeholder="Enter full name"
          />
          <FieldError>{errors.name}</FieldError>
        </div>

        <div>
          <Label htmlFor="voter-phone">Phone number</Label>
          <Input
            id="voter-phone"
            type="tel"
            value={voterPhone}
            invalid={Boolean(errors.phone)}
            onChange={(e) => setVoterPhone(e.target.value)}
            placeholder="Enter phone number"
            className="tabular-nums"
          />
          <FieldError>{errors.phone}</FieldError>
        </div>

        <div>
          <Label htmlFor="voter-status">Status</Label>
          <Select
            id="voter-status"
            value={voterStatus}
            onChange={(e) => setVoterStatus(e.target.value)}
          >
            <option value="Verified">Verified</option>
            <option value="Pending">Pending</option>
          </Select>
        </div>

        {!isEditing && (
          <div className="flex gap-2.5 p-3 rounded-[var(--sv-radius-md)] bg-[var(--sv-surface-subtle)] border border-[var(--sv-border)]">
            <Info className="w-4 h-4 text-[var(--sv-accent)] shrink-0 mt-0.5" aria-hidden="true" />
            <p className="text-[12.5px] text-[var(--sv-text-secondary)] leading-relaxed">
              A one-time secret code will be generated automatically so the voter can sign in and cast their ballot.
            </p>
          </div>
        )}
      </form>
    </Modal>
  );
};

export default AddVoterModal;