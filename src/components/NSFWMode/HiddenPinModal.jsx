import React, { useState, useRef, useEffect } from 'react';
import './HiddenPinModal.css';

const HiddenPinModal = ({ mode, onSuccess, onClose }) => {
  const [pin, setPin] = useState(['', '', '', '']);
  const [confirmPin, setConfirmPin] = useState(['', '', '', '']);
  const [step, setStep] = useState('enter'); // 'enter' or 'confirm' (for setup mode)
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const inputRefs = [useRef(), useRef(), useRef(), useRef()];
  const confirmRefs = [useRef(), useRef(), useRef(), useRef()];

  // Focus first input on mount
  useEffect(() => {
    inputRefs[0].current?.focus();
  }, []);

  const handlePinChange = (index, value, isConfirm = false) => {
    if (!/^\d*$/.test(value)) return; // Only digits

    const newPin = isConfirm ? [...confirmPin] : [...pin];
    newPin[index] = value.slice(-1); // Only last digit

    if (isConfirm) {
      setConfirmPin(newPin);
    } else {
      setPin(newPin);
    }

    setError('');

    // Auto-focus next input
    if (value && index < 3) {
      const refs = isConfirm ? confirmRefs : inputRefs;
      refs[index + 1].current?.focus();
    }

    // Auto-submit when all digits entered
    if (value && index === 3) {
      const fullPin = newPin.join('');
      if (fullPin.length === 4) {
        if (mode === 'setup' && step === 'enter') {
          // Move to confirm step
          setTimeout(() => {
            setStep('confirm');
            confirmRefs[0].current?.focus();
          }, 100);
        } else if (mode === 'setup' && step === 'confirm' && isConfirm) {
          // Verify PINs match
          const enteredPin = pin.join('');
          if (fullPin === enteredPin) {
            handleSetPin(enteredPin);
          } else {
            setError('PINs do not match');
            setConfirmPin(['', '', '', '']);
            confirmRefs[0].current?.focus();
          }
        } else if (mode === 'verify') {
          handleVerifyPin(fullPin);
        }
      }
    }
  };

  const handleKeyDown = (index, e, isConfirm = false) => {
    if (e.key === 'Backspace' && !e.target.value && index > 0) {
      const refs = isConfirm ? confirmRefs : inputRefs;
      refs[index - 1].current?.focus();
    }
  };

  const handleSetPin = async (pinValue) => {
    setLoading(true);
    try {
      const result = await window.api.vault.setHiddenPin(pinValue);
      if (result.success) {
        onSuccess();
      } else {
        setError(result.error || 'Failed to set PIN');
      }
    } catch (err) {
      setError('Error setting PIN');
    }
    setLoading(false);
  };

  const handleVerifyPin = async (pinValue) => {
    setLoading(true);
    try {
      const result = await window.api.vault.verifyHiddenPin(pinValue);
      if (result.success) {
        onSuccess();
      } else {
        setError('Incorrect PIN');
        setPin(['', '', '', '']);
        inputRefs[0].current?.focus();
      }
    } catch (err) {
      setError('Error verifying PIN');
    }
    setLoading(false);
  };

  const renderPinInputs = (values, refs, isConfirm = false) => (
    <div className="pin-inputs">
      {values.map((digit, index) => (
        <input
          key={index}
          ref={refs[index]}
          type="password"
          inputMode="numeric"
          maxLength={1}
          value={digit}
          onChange={(e) => handlePinChange(index, e.target.value, isConfirm)}
          onKeyDown={(e) => handleKeyDown(index, e, isConfirm)}
          className="pin-digit"
          disabled={loading}
        />
      ))}
    </div>
  );

  return (
    <div className="pin-modal-overlay" onClick={onClose}>
      <div className="pin-modal" onClick={(e) => e.stopPropagation()}>
        <button className="pin-modal-close" onClick={onClose}>×</button>

        <div className="pin-modal-icon">
          {mode === 'setup' ? '🔐' : '🔒'}
        </div>

        <h2 className="pin-modal-title">
          {mode === 'setup'
            ? (step === 'enter' ? 'Set Hidden Files PIN' : 'Confirm PIN')
            : 'Enter PIN'
          }
        </h2>

        <p className="pin-modal-subtitle">
          {mode === 'setup'
            ? (step === 'enter'
                ? 'Create a 4-digit PIN to protect your hidden files'
                : 'Enter your PIN again to confirm'
              )
            : 'Enter your 4-digit PIN to view hidden files'
          }
        </p>

        {step === 'enter' && renderPinInputs(pin, inputRefs, false)}
        {step === 'confirm' && renderPinInputs(confirmPin, confirmRefs, true)}

        {error && <p className="pin-error">{error}</p>}

        {loading && <p className="pin-loading">Verifying...</p>}
      </div>
    </div>
  );
};

export default HiddenPinModal;
