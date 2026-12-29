import { useState, type FormEvent } from 'react';
import { saveFlowerAttendancePerson } from '../../../../services/flowers/attendance';
import { extractSupabaseErrorMessage } from '../../../../lib/supabase/errors';
import type { FlowerBranchOption } from '../../shared/types/flower-inventory';
import type { FlowerAttendancePerson, SaveFlowerAttendancePersonInput } from '../../shared/types/flower-attendance';

interface AttendanceStaffPanelProps {
  people: FlowerAttendancePerson[];
  branches: FlowerBranchOption[];
  onChanged: () => Promise<void>;
}

/** Admin and co-admin: who appears on each branch's clock-in list. */
export default function AttendanceStaffPanel({ people, branches, onChanged }: AttendanceStaffPanelProps) {
  const [name, setName] = useState('');
  const [branchId, setBranchId] = useState('');
  const [editing, setEditing] = useState<FlowerAttendancePerson | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const selectedBranch = branchId || branches[0]?.id || '';

  async function save(input: SaveFlowerAttendancePersonInput): Promise<boolean> {
    const duplicate = people.some(
      (person) =>
        person.id !== input.id &&
        person.is_active &&
        input.is_active !== false &&
        person.branch_id === input.branch_id &&
        person.name.trim().toLowerCase() === input.name.trim().toLowerCase(),
    );
    if (duplicate) {
      setErrorMessage(`${input.name.trim()} is already on that branch's list. Add a last name or initial so they don't get mixed up.`);
      return false;
    }
    setBusy(true);
    setErrorMessage('');
    try {
      await saveFlowerAttendancePerson(input);
      await onChanged();
      return true;
    } catch (error) {
      setErrorMessage(extractSupabaseErrorMessage(error, 'Could not save the staff list.'));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function handleAdd(event: FormEvent) {
    event.preventDefault();
    if (await save({ name, branch_id: selectedBranch })) setName('');
  }

  async function handleEdit(event: FormEvent) {
    event.preventDefault();
    if (editing && (await save(editing))) setEditing(null);
  }

  const branchOptions = branches.map((branch) => (
    <option key={branch.id} value={branch.id}>
      {branch.name}
    </option>
  ));
  const removed = people.filter((person) => !person.is_active);

  return (
    <div className="space-y-5">
      <form onSubmit={(event) => void handleAdd(event)} className="grid gap-3 rounded-2xl border border-brand-muted/40 bg-white p-4 sm:grid-cols-[1fr_200px_auto] sm:items-end">
        <label className="text-sm font-medium text-brand-brown">
          Staff name
          <input className="flower-input mt-1.5" value={name} onChange={(event) => setName(event.target.value)} maxLength={60} required />
        </label>
        <label className="text-sm font-medium text-brand-brown">
          Branch
          <select className="flower-input mt-1.5" value={selectedBranch} onChange={(event) => setBranchId(event.target.value)}>
            {branchOptions}
          </select>
        </label>
        <button type="submit" className="flower-btn-primary" disabled={busy || !selectedBranch}>
          Add
        </button>
      </form>

      {errorMessage ? (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {errorMessage}
        </p>
      ) : null}

      {branches.map((branch) => {
        const list = people.filter((person) => person.is_active && person.branch_id === branch.id);
        return (
          <section key={branch.id}>
            <h3 className="text-sm font-semibold text-brand-dark">
              {branch.name} <span className="font-normal text-brand-brown/60">({list.length})</span>
            </h3>
            {list.length === 0 ? <p className="mt-2 text-sm text-brand-brown/60">No names yet.</p> : null}
            <ul className="mt-2 divide-y divide-brand-muted/30 rounded-xl border border-brand-muted/40 bg-white empty:hidden">
              {list.map((person) => (
                <li key={person.id} className="px-4 py-2.5">
                  {editing?.id === person.id ? (
                    <form onSubmit={(event) => void handleEdit(event)} className="grid gap-2 sm:grid-cols-[1fr_180px_auto_auto]">
                      <input
                        aria-label="Name"
                        className="flower-input"
                        value={editing.name}
                        onChange={(event) => setEditing({ ...editing, name: event.target.value })}
                        maxLength={60}
                        required
                      />
                      <select
                        aria-label="Branch"
                        className="flower-input"
                        value={editing.branch_id}
                        onChange={(event) => setEditing({ ...editing, branch_id: event.target.value })}
                      >
                        {branchOptions}
                      </select>
                      <button type="submit" className="flower-btn-primary" disabled={busy}>Save</button>
                      <button type="button" className="flower-btn-secondary" onClick={() => setEditing(null)}>Cancel</button>
                    </form>
                  ) : (
                    <div className="flex items-center justify-between gap-3">
                      <span className="min-w-0 truncate text-sm font-medium text-brand-dark">{person.name}</span>
                      <span className="flex shrink-0 gap-1 text-xs font-semibold">
                        <button type="button" className="min-h-[40px] px-2 text-brand-brown hover:underline" onClick={() => setEditing(person)}>
                          Edit
                        </button>
                        <button
                          type="button"
                          className="min-h-[40px] px-2 text-red-700 hover:underline"
                          disabled={busy}
                          onClick={() => void save({ ...person, is_active: false })}
                        >
                          Remove
                        </button>
                      </span>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        );
      })}

      {removed.length > 0 ? (
        <section>
          <h3 className="text-sm font-semibold text-brand-dark">Removed</h3>
          <p className="mt-1 text-xs text-brand-brown/65">They can't time in anymore, but their past days stay in the summary.</p>
          <ul className="mt-2 divide-y divide-brand-muted/30 rounded-xl border border-brand-muted/40">
            {removed.map((person) => (
              <li key={person.id} className="flex items-center justify-between gap-3 px-4 py-2 text-sm text-brand-brown/70">
                {person.name}
                <button
                  type="button"
                  className="min-h-[40px] px-2 text-xs font-semibold text-brand-brown hover:underline"
                  disabled={busy}
                  onClick={() => void save({ ...person, is_active: true })}
                >
                  Add back
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
