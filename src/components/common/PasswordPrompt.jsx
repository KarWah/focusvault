import React, { useState } from 'react';
import Modal from './Modal';
import './PasswordPrompt.css';

const PasswordPrompt = ({ isOpen, onClose, onSubmit, isFirstTime = false }) => {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!password) {
      setError('Password is required');
      return;
    }

    if (isFirstTime && password !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }

    if (isFirstTime && password.length < 8) {
      setError('Password must be at least 8 characters');
      return;
    }

    setLoading(true);
    const result = await onSubmit(password);
    setLoading(false);

    if (!result.success) {
      setError(result.error || 'Authentication failed');
      setPassword('');
      setConfirmPassword('');
    } else {
      setPassword('');
      setConfirmPassword('');
      onClose();
    }
  };

  const handleClose = () => {
    if (!loading) {
      setPassword('');
      setConfirmPassword('');
      setError('');
      onClose();
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title={isFirstTime ? 'Create Master Password' : 'Enter Master Password'}
      showCloseButton={!loading}
    >
      <form onSubmit={handleSubmit} className="password-form">
        {isFirstTime && (
          <p className="password-hint">
            Create a master password to protect your encrypted files. This password cannot be
            recovered if lost!
          </p>
        )}

        <div className="form-group">
          <label htmlFor="password">Password</label>
          <input
            type="password"
            id="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={loading}
            autoFocus
            placeholder={isFirstTime ? 'Create a strong password' : 'Enter your password'}
          />
        </div>

        {isFirstTime && (
          <div className="form-group">
            <label htmlFor="confirmPassword">Confirm Password</label>
            <input
              type="password"
              id="confirmPassword"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              disabled={loading}
              placeholder="Confirm your password"
            />
          </div>
        )}

        {error && <div className="error-message">{error}</div>}

        <div className="form-actions">
          <button type="button" onClick={handleClose} disabled={loading} className="btn-secondary">
            Cancel
          </button>
          <button type="submit" disabled={loading} className="btn-primary">
            {loading ? 'Processing...' : isFirstTime ? 'Create' : 'Unlock'}
          </button>
        </div>
      </form>
    </Modal>
  );
};

export default PasswordPrompt;
