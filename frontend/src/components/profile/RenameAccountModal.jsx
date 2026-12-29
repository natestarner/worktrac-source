import { useState } from 'react';
import Modal from '../shared/Modal';
import Button from '../shared/Button';
import Input from '../shared/Input';
import { useAuth } from '../../context/AuthContext';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import { renameAccount } from '../../api/account';
import { fieldLabelStyle } from '../auth/authStyles';
import { FIELD_LIMITS } from '../../utils/fieldLimits';

/**
 * What the household (a trainer's practice) is called. Owner only, on Profile.
 *
 * Online-only (Tier-3) like the account's other settings: the name goes into the next invitation the
 * server sends, so "saved" has to mean the server has it.
 */
export default function RenameAccountModal({ noun, name, onClose }) {
  const { refreshPeople } = useAuth();
  const [value, setValue] = useState(name);
  const [error, setError] = useState(null);
  const { online, pending, run } = useGatedMutation({
    offlineMessage: `Renaming your ${noun} needs a connection.`,
    errorMessage: "That didn't save. Try again.",
    onError: setError,
  });
  const trimmed = value.trim();

  const save = run(async () => {
    setError(null);
    if (trimmed !== name) {
      await renameAccount(trimmed);
      await refreshPeople();
    }
    onClose();
  });

  return (
    <Modal title={`Rename ${noun}`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); if (trimmed) save(); }}>
        <label htmlFor="rename-account" style={fieldLabelStyle}>Name</label>
        <Input
          id="rename-account"
          value={value}
          onChange={(e) => { setValue(e.target.value); setError(null); }}
          maxLength={FIELD_LIMITS.accountName}
          error={error}
          autoFocus
        />
        <p className="rename-account-note">Shown in the invitations you send.</p>
        <Button type="submit" variant="primary" size="lg" fullWidth disabled={!online || pending || !trimmed}>
          {pending ? 'Saving…' : 'Save'}
        </Button>
      </form>
    </Modal>
  );
}
