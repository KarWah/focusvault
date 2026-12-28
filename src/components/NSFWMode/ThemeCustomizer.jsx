import React, { useEffect, useRef, useState } from 'react';
import { DEFAULT_THEME, imageFileToDataUrl } from './vaultUtils';
import { confirmDialog, toast } from './Dialogs';
import './ThemeCustomizer.css';

const COLOR_FIELDS = [
  { key: 'primary', label: 'Primary', description: 'Buttons, highlights' },
  { key: 'secondary', label: 'Secondary', description: 'Secondary accents' },
  { key: 'accent', label: 'Accent', description: 'Badges, focus rings' },
  { key: 'background', label: 'Background', description: 'Main background' },
  { key: 'surface', label: 'Surface', description: 'Cards, panels' },
  { key: 'text', label: 'Text', description: 'Primary text' },
];

const POSITIONS = [
  'top left', 'top center', 'top right',
  'center left', 'center center', 'center right',
  'bottom left', 'bottom center', 'bottom right',
];

const HEX = /^#[0-9a-f]{6}$/i;

/**
 * Props: theme, stickers, stickersVisible, onSave(theme) -> Promise, onClose,
 *        onStickerAdd(dataUrl) -> Promise, onStickerDelete(id), onStickersClear()
 */
const ThemeCustomizer = ({
  theme, stickers, stickersVisible, onSave, onClose, onStickerAdd, onStickerDelete, onStickersClear,
}) => {
  const [tab, setTab] = useState('colors');
  const [colors, setColors] = useState({ ...DEFAULT_THEME.colors, ...theme.colors });
  const [backgroundImage, setBackgroundImage] = useState(theme.backgroundImage || null);
  const [backgroundSize, setBackgroundSize] = useState(theme.backgroundSize || 'cover');
  const [backgroundPosition, setBackgroundPosition] = useState(theme.backgroundPosition || 'center center');
  const [busy, setBusy] = useState('');
  const bgInput = useRef(null);
  const stickerInput = useRef(null);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const setColor = (key, value) => setColors((prev) => ({ ...prev, [key]: value }));

  const pickBackground = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy('Processing image…');
    try {
      setBackgroundImage(await imageFileToDataUrl(file, 1920, { keepGifBytes: 2 * 1024 * 1024 }));
    } catch (err) {
      toast(`Could not use that image: ${err.message}`, { type: 'error' });
    }
    setBusy('');
  };

  const pickStickers = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    setBusy('Adding sticker…');
    for (const file of files) {
      try {
        const data = await imageFileToDataUrl(file, 512, { alpha: true });
        await onStickerAdd(data);
      } catch (err) {
        toast(`${file.name}: ${err.message}`, { type: 'error' });
      }
    }
    setBusy('');
  };

  const clearStickers = async () => {
    if (await confirmDialog({ title: 'Remove all stickers?', confirmLabel: 'Remove all', danger: true })) {
      onStickersClear();
    }
  };

  const save = async () => {
    const bad = COLOR_FIELDS.find((f) => !HEX.test(colors[f.key]));
    if (bad) {
      setTab('colors');
      toast(`${bad.label} color must look like #a1b2c3`, { type: 'error' });
      return;
    }
    setBusy('Saving…');
    const ok = await onSave({ colors, backgroundImage, backgroundSize, backgroundPosition });
    setBusy('');
    if (ok !== false) onClose();
  };

  const reset = () => {
    setColors(DEFAULT_THEME.colors);
    setBackgroundImage(null);
    setBackgroundSize('cover');
    setBackgroundPosition('center center');
  };

  // Live preview of the colors inside the modal itself.
  const previewVars = {
    '--tc-primary': HEX.test(colors.primary) ? colors.primary : undefined,
    '--tc-surface': HEX.test(colors.surface) ? colors.surface : undefined,
    '--tc-bg': HEX.test(colors.background) ? colors.background : undefined,
    '--tc-text': HEX.test(colors.text) ? colors.text : undefined,
    '--tc-accent': HEX.test(colors.accent) ? colors.accent : undefined,
  };

  return (
    <div className="tc-overlay" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="tc-modal" role="dialog" aria-modal="true" aria-label="Customize vault" style={previewVars}>
        <header className="tc-header">
          <h2>Customize vault</h2>
          <button onClick={onClose} className="tc-close" aria-label="Close">×</button>
        </header>

        <div className="tc-tabs" role="tablist">
          {['colors', 'background', 'stickers'].map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              className={tab === t ? 'active' : ''}
              onClick={() => setTab(t)}
            >
              {t[0].toUpperCase() + t.slice(1)}
            </button>
          ))}
        </div>

        <div className="tc-content">
          {tab === 'colors' && (
            <div className="tc-colors">
              {COLOR_FIELDS.map((f) => (
                <div key={f.key} className="tc-color-row">
                  <div className="tc-color-info">
                    <label htmlFor={`tc-${f.key}`}>{f.label}</label>
                    <span>{f.description}</span>
                  </div>
                  <input
                    type="color"
                    value={HEX.test(colors[f.key]) ? colors[f.key] : '#000000'}
                    onChange={(e) => setColor(f.key, e.target.value)}
                    className="tc-swatch"
                    aria-label={`${f.label} color`}
                  />
                  <input
                    id={`tc-${f.key}`}
                    type="text"
                    value={colors[f.key]}
                    onChange={(e) => setColor(f.key, e.target.value.trim())}
                    className={`tc-hex${HEX.test(colors[f.key]) ? '' : ' invalid'}`}
                    maxLength={7}
                    spellCheck={false}
                  />
                </div>
              ))}
              <div className="tc-preview">
                <div className="tc-preview-card">
                  <span className="tc-preview-title">Preview</span>
                  <span className="tc-preview-chip">Badge</span>
                  <button type="button" className="tc-preview-btn">Button</button>
                </div>
              </div>
            </div>
          )}

          {tab === 'background' && (
            <div className="tc-bg">
              <div
                className="tc-bg-preview"
                style={{
                  backgroundImage: backgroundImage ? `url(${backgroundImage})` : 'none',
                  backgroundSize,
                  backgroundPosition,
                }}
              >
                {!backgroundImage && <span>No background image</span>}
              </div>

              <div className="tc-row">
                <button className="tc-btn" onClick={() => bgInput.current?.click()} disabled={!!busy}>
                  {backgroundImage ? 'Change image' : 'Choose image'}
                </button>
                {backgroundImage && (
                  <button className="tc-btn danger" onClick={() => setBackgroundImage(null)}>Remove</button>
                )}
              </div>

              {backgroundImage && (
                <>
                  <div className="tc-option">
                    <span className="tc-label">Size</span>
                    <div className="tc-seg">
                      {[['cover', 'Cover'], ['contain', 'Contain'], ['auto', 'Original']].map(([v, l]) => (
                        <button key={v} className={backgroundSize === v ? 'active' : ''} onClick={() => setBackgroundSize(v)}>{l}</button>
                      ))}
                    </div>
                  </div>
                  <div className="tc-option">
                    <span className="tc-label">Position</span>
                    <div className="tc-pos-grid">
                      {POSITIONS.map((pos) => (
                        <button
                          key={pos}
                          className={backgroundPosition === pos ? 'active' : ''}
                          onClick={() => setBackgroundPosition(pos)}
                          title={pos}
                          aria-label={pos}
                        ><span /></button>
                      ))}
                    </div>
                  </div>
                </>
              )}
              <p className="tc-tip">Images are downscaled to 1920 px. Dark images read best.</p>
            </div>
          )}

          {tab === 'stickers' && (
            <div className="tc-stickers">
              <div className="tc-sticker-grid">
                {stickers.map((s) => (
                  <div key={s.id} className="tc-sticker">
                    <img src={s.imageData} alt="" />
                    <button onClick={() => onStickerDelete(s.id)} aria-label="Remove sticker">×</button>
                  </div>
                ))}
                <button className="tc-sticker-add" onClick={() => stickerInput.current?.click()} disabled={!!busy}>
                  <span>+</span>Add
                </button>
              </div>
              {stickers.length > 0 && (
                <button className="tc-btn danger tc-clear" onClick={clearStickers}>Remove all stickers</button>
              )}
              <p className="tc-tip">
                Drag stickers anywhere on the vault; pull the round handle to resize. Tap a sticker on a
                touchscreen to show its controls.
                {!stickersVisible && ' Stickers are hidden on narrow screens.'}
              </p>
            </div>
          )}
        </div>

        <footer className="tc-footer">
          <button onClick={reset} className="tc-btn ghost">Reset</button>
          <span className="tc-busy">{busy}</span>
          <button onClick={onClose} className="tc-btn">Cancel</button>
          <button onClick={save} className="tc-btn primary" disabled={!!busy}>Save</button>
        </footer>

        <input ref={bgInput} type="file" accept="image/*" hidden onChange={pickBackground} />
        <input ref={stickerInput} type="file" accept="image/*" multiple hidden onChange={pickStickers} />
      </div>
    </div>
  );
};

export default ThemeCustomizer;
