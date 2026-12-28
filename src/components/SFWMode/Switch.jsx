import React from 'react';

/** iOS-style toggle. */
const Switch = ({ checked, onChange, label, disabled }) => (
  <button
    type="button"
    role="switch"
    aria-checked={!!checked}
    aria-label={label}
    className="fv-switch"
    disabled={disabled}
    onClick={() => onChange(!checked)}
  >
    <span className="fv-switch-knob" aria-hidden="true" />
  </button>
);

export default Switch;
