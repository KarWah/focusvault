import React, { memo } from 'react';
import { ChevronDown } from 'lucide-react';

/**
 * Compact chip that opens the native picker (good on phones, no popover code).
 * options: [[value, label], ...]
 */
const ChipSelect = ({ icon: Icon, label, value, options, onChange, active, className = '', iconClass = '' }) => {
  const current = options.find(([v]) => String(v) === String(value));
  return (
    <label className={`fv-chip-select${active ? ' active' : ''} ${className}`}>
      {Icon && <Icon size={14} strokeWidth={1.9} aria-hidden="true" className={iconClass} />}
      <span className="fv-chip-text">{current ? current[1] : label}</span>
      <ChevronDown size={13} strokeWidth={2} aria-hidden="true" className="fv-chip-caret" />
      <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
        {options.map(([v, l]) => (
          <option key={v} value={v}>{l}</option>
        ))}
      </select>
    </label>
  );
};

export default memo(ChipSelect);
