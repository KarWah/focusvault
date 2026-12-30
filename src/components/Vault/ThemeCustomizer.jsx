import React, { useEffect, useMemo, useState } from 'react';
import {
  X, Palette, Wallpaper, Sticker, Check, ChevronDown, Flame, Trash2, Plus, TriangleAlert,
  RotateCcw, Film,
} from 'lucide-react';
import api from '../../api';
import {
  DEFAULT_COLORS, DEFAULT_BG, PRESETS, isVideoMime,
} from './vaultUtils';
import { ThemeBackground } from './ThemeMedia';
import MediaPicker from './MediaPicker';
import { confirmDialog, toast } from './Dialogs';
import './ThemeCustomizer.css';

const COLOR_FIELDS = [
  { key: 'primary', label: 'Primary', description: 'Buttons, glow' },
  { key: 'secondary', label: 'Secondary', description: 'Gradients' },
  { key: 'accent', label: 'Accent', description: 'Highlights, focus' },
  { key: 'background', label: 'Background', description: 'Deepest layer' },
  { key: 'surface', label: 'Surface', description: 'Panels, cards' },
  { key: 'text', label: 'Text', description: 'Main text' },
];

const POSITIONS = [
  'top left', 'top center', 'top right',
  'center left', 'center center', 'center right',
  'bottom left', 'bottom center', 'bottom right',
];

export const VIDEO_STICKER_WARN = 4;
const HEX = /^#[0-9a-f]{6}$/i;
const same = (a, b) => (a || '').toLowerCase() === (b || '').toLowerCase();

/**
 * Side drawer (desktop) / bottom sheet (phone). Colours + background are drafts, previewed
 * live on the vault through onPreview(draft) and stored on Save. Sticker changes apply at once.
 * Props: theme, stickers, isLocal, hiddenUnlocked, stickersVisible, initialTab,
 *        onPreview(draft|null), onSave({colors, background}) -> Promise<bool>, onClose(),
 *        onStickersAdd(files) -> Promise, onStickerUpdate(id, changes), onStickerDelete(id),
 *        onStickersClear(), onSessionExpired()
 */
const ThemeCustomizer = ({
  theme, stickers, isLocal, hiddenUnlocked, stickersVisible, initialTab = 'mood',
  onPreview, onSave, onClose, onStickersAdd, onStickerUpdate, onStickerDelete, onStickersClear, onSessionExpired,
}) => {
  const [tab, setTab] = useState(initialTab);
  const [colors, setColors] = useState({ ...DEFAULT_COLORS, ...theme.colors });
  const [background, setBackground] = useState(theme.background || null);
  const [dropLegacy, setDropLegacy] = useState(false);
  const [fineTune, setFineTune] = useState(false);
  const [picker, setPicker] = useState(null); // 'background' | 'sticker'
  const [saving, setSaving] = useState(false);

  const legacyImage = !background && !dropLegacy ? theme.backgroundImage : null;
  const validColors = COLOR_FIELDS.every((f) => HEX.test(colors[f.key]));
  const dirty = useMemo(
    () => COLOR_FIELDS.some((f) => !same(colors[f.key], theme.colors?.[f.key]))
      || JSON.stringify(background || null) !== JSON.stringify(theme.background || null)
      || dropLegacy,
    [colors, background, dropLegacy, theme],
  );

  // live preview on the vault
  useEffect(() => {
    onPreview({
      colors: validColors ? colors : theme.colors,
      background,
      backgroundImage: legacyImage,
    });
  }, [colors, background, legacyImage, validColors, theme.colors, onPreview]);
  useEffect(() => () => onPreview(null), [onPreview]);

  useEffect(() => {
    const onKey = (e) => {
      if (picker) return;
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, picker]);

  const setColor = (key, value) => setColors((prev) => ({ ...prev, [key]: value }));
  const applyPreset = (p) => setColors((prev) => ({ ...prev, primary: p.primary, secondary: p.secondary, accent: p.accent }));
  const activePreset = PRESETS.find((p) => same(p.primary, colors.primary) && same(p.secondary, colors.secondary) && same(p.accent, colors.accent));

  const setBg = (changes) => setBackground((b) => (b ? { ...b, ...changes } : b));

  const pickBackground = async ([file]) => {
    if (!file) return;
    setBackground((b) => {
      const fit = b?.fit === 'tile' && isVideoMime(file.mimeType) ? 'cover' : (b?.fit || DEFAULT_BG.fit);
      return { ...DEFAULT_BG, ...(b || {}), fit, fileId: file.id, mimeType: file.mimeType };
    });
    setPicker(null);
    setTab('background');
  };

  const addStickers = async (files) => {
    await onStickersAdd(files);
    setPicker(null);
    setTab('stickers');
  };

  const clearStickers = async () => {
    if (await confirmDialog({ title: 'Remove all stickers?', confirmLabel: 'Remove all', danger: true })) {
      onStickersClear();
    }
  };

  const save = async () => {
    const bad = COLOR_FIELDS.find((f) => !HEX.test(colors[f.key]));
    if (bad) {
      setTab('mood');
      setFineTune(true);
      toast(`${bad.label} colour must look like #a1b2c3`, { type: 'error' });
      return;
    }
    setSaving(true);
    const ok = await onSave({ colors, background });
    setSaving(false);
    if (ok !== false) onClose();
  };

  const reset = () => {
    setColors(DEFAULT_COLORS);
    setBackground(null);
    setDropLegacy(true);
  };

  const videoStickers = stickers.filter((s) => isVideoMime(s.mimeType)).length;
  const bgIsVideo = background && isVideoMime(background.mimeType);

  const TABS = [
    { key: 'mood', label: 'Mood', Icon: Palette },
    { key: 'background', label: 'Background', Icon: Wallpaper },
    { key: 'stickers', label: 'Stickers', Icon: Sticker, count: stickers.length },
  ];

  return (
    <>
      <div className="tc-scrim" onPointerDown={onClose} />
      <aside className="tc-drawer" role="dialog" aria-modal="true" aria-label="Customize vault">
        <span className="tc-grabber" aria-hidden="true" />
        <header className="tc-head">
          <div>
            <span className="tc-kicker">Make it yours</span>
            <h2>Atmosphere</h2>
          </div>
          <button className="tc-x" onClick={onClose} aria-label="Close"><X /></button>
        </header>

        <nav className="tc-tabs" role="tablist">
          {TABS.map(({ key, label, Icon, count }) => (
            <button key={key} role="tab" aria-selected={tab === key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}>
              <Icon /><span>{label}</span>{count > 0 && <em>{count}</em>}
            </button>
          ))}
        </nav>

        <div className="tc-body">
          {tab === 'mood' && (
            <section className="tc-section">
              <h3 className="tc-h">Accent mood</h3>
              <div className="tc-presets">
                {PRESETS.map((p) => (
                  <button
                    key={p.key}
                    className={`tc-preset${activePreset?.key === p.key ? ' active' : ''}`}
                    onClick={() => applyPreset(p)}
                    aria-pressed={activePreset?.key === p.key}
                  >
                    <span
                      className="tc-preset-orb"
                      style={{ background: `radial-gradient(circle at 32% 28%, ${p.accent}, ${p.primary} 45%, ${p.secondary} 100%)`, '--orb': p.primary }}
                    >
                      {activePreset?.key === p.key && <Check strokeWidth={3} />}
                    </span>
                    <span className="tc-preset-label">{p.label}</span>
                  </button>
                ))}
              </div>

              <div className="tc-sample" aria-hidden="true">
                <span className="tc-sample-title">Velvet hour</span>
                <span className="tc-sample-chip">Private</span>
                <span className="tc-sample-btn"><Flame /> Import</span>
              </div>

              <button className={`tc-disclosure${fineTune ? ' open' : ''}`} onClick={() => setFineTune((v) => !v)} aria-expanded={fineTune}>
                <span>Fine-tune colours</span><ChevronDown />
              </button>
              {fineTune && (
                <div className="tc-colors">
                  {COLOR_FIELDS.map((f) => (
                    <div key={f.key} className="tc-color-row">
                      <label className="tc-swatch" style={{ background: HEX.test(colors[f.key]) ? colors[f.key] : '#000' }}>
                        <input
                          type="color"
                          value={HEX.test(colors[f.key]) ? colors[f.key] : '#000000'}
                          onChange={(e) => setColor(f.key, e.target.value)}
                          aria-label={`${f.label} colour`}
                        />
                      </label>
                      <div className="tc-color-info">
                        <label htmlFor={`tc-${f.key}`}>{f.label}</label>
                        <span>{f.description}</span>
                      </div>
                      <input
                        id={`tc-${f.key}`}
                        type="text"
                        value={colors[f.key]}
                        onChange={(e) => setColor(f.key, e.target.value.trim())}
                        className={`tc-hex${HEX.test(colors[f.key]) ? '' : ' invalid'}`}
                        maxLength={7}
                        spellCheck={false}
                        autoComplete="off"
                      />
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {tab === 'background' && (
            <section className="tc-section">
              <div className="tc-preview">
                {background || legacyImage ? (
                  <ThemeBackground
                    className="tc-preview-layer"
                    background={background}
                    legacyImage={legacyImage}
                    legacySize={theme.backgroundSize}
                    legacyPosition={theme.backgroundPosition}
                  />
                ) : (
                  <div className="tc-preview-empty"><Wallpaper /><span>No background — just velvet dark</span></div>
                )}
                {bgIsVideo && <span className="tc-preview-tag"><Film /> Video</span>}
              </div>

              <div className="tc-row">
                <button className="tc-btn primary" onClick={() => setPicker('background')}>
                  <Wallpaper />{background || legacyImage ? 'Change' : 'Choose from vault'}
                </button>
                {(background || legacyImage) && (
                  <button className="tc-btn" onClick={() => { setBackground(null); setDropLegacy(true); }}>
                    <Trash2 />Remove
                  </button>
                )}
              </div>

              {background && (
                <>
                  <div className="tc-field">
                    <span className="tc-h">Fit</span>
                    <div className="tc-seg">
                      {[['cover', 'Fill'], ['contain', 'Fit'], ['tile', 'Tile']].map(([v, l]) => (
                        <button
                          key={v}
                          className={(background.fit || 'cover') === v ? 'active' : ''}
                          onClick={() => setBg({ fit: v })}
                          disabled={v === 'tile' && bgIsVideo}
                          title={v === 'tile' && bgIsVideo ? 'Videos cannot be tiled' : undefined}
                        >{l}</button>
                      ))}
                    </div>
                  </div>

                  <div className="tc-field tc-field-pos">
                    <span className="tc-h">Focus point</span>
                    <div className="tc-pos-grid">
                      {POSITIONS.map((pos) => (
                        <button
                          key={pos}
                          className={(background.position || 'center center') === pos ? 'active' : ''}
                          onClick={() => setBg({ position: pos })}
                          title={pos}
                          aria-label={pos}
                        ><span /></button>
                      ))}
                    </div>
                  </div>

                  <label className="tc-slider">
                    <span className="tc-h">Shade <em>{Math.round((background.dim ?? DEFAULT_BG.dim) * 100)}%</em></span>
                    <input
                      type="range" min="0" max="0.9" step="0.05"
                      value={background.dim ?? DEFAULT_BG.dim}
                      onChange={(e) => setBg({ dim: Number(e.target.value) })}
                    />
                  </label>
                  <label className="tc-slider">
                    <span className="tc-h">Soft focus <em>{background.blur ?? 0}px</em></span>
                    <input
                      type="range" min="0" max="20" step="1"
                      value={background.blur ?? 0}
                      onChange={(e) => setBg({ blur: Number(e.target.value) })}
                    />
                  </label>
                  {bgIsVideo && (background.blur ?? 0) > 0 && (
                    <p className="tc-note">Blurring a video background costs extra CPU on slower devices.</p>
                  )}
                </>
              )}
              <p className="tc-tip">Photos, GIFs and videos all work. Videos play muted and pause while you view files.</p>
            </section>
          )}

          {tab === 'stickers' && (
            <section className="tc-section">
              <button className="tc-btn primary tc-wide" onClick={() => setPicker('sticker')}>
                <Plus />Add stickers from vault
              </button>

              {videoStickers > VIDEO_STICKER_WARN && (
                <p className="tc-warn"><TriangleAlert />{videoStickers} video stickers are playing at once. More than {VIDEO_STICKER_WARN} can make the vault slow on phones and older PCs.</p>
              )}

              {stickers.length === 0 ? (
                <div className="tc-empty">
                  <Sticker />
                  <p>No stickers yet. Pick images, GIFs or videos from your vault and arrange them anywhere.</p>
                </div>
              ) : (
                <ul className="tc-stickers">
                  {stickers.map((s) => (
                    <li key={s.id} className="tc-sticker">
                      <span className="tc-sticker-thumb">
                        {s.fileId
                          ? <img src={api.vault.thumbUrl(s.fileId)} alt="" loading="lazy" onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} />
                          : s.imageData && <img src={s.imageData} alt="" />}
                        {isVideoMime(s.mimeType) && <Film className="tc-sticker-kind" />}
                      </span>
                      <label className="tc-sticker-op">
                        <span>Opacity</span>
                        <input
                          key={s.opacity ?? 1}
                          type="range" min="0.1" max="1" step="0.05"
                          defaultValue={s.opacity ?? 1}
                          onPointerUp={(e) => onStickerUpdate(s.id, { opacity: Number(e.currentTarget.value) })}
                          onKeyUp={(e) => onStickerUpdate(s.id, { opacity: Number(e.currentTarget.value) })}
                          aria-label="Sticker opacity"
                        />
                      </label>
                      <button className="tc-icon" onClick={() => onStickerUpdate(s.id, { rotation: 0 })} title="Straighten" aria-label="Straighten"><RotateCcw /></button>
                      <button className="tc-icon danger" onClick={() => onStickerDelete(s.id)} title="Remove" aria-label="Remove sticker"><Trash2 /></button>
                    </li>
                  ))}
                </ul>
              )}

              {stickers.length > 1 && (
                <button className="tc-link danger" onClick={clearStickers}>Remove all stickers</button>
              )}
              <p className="tc-tip">
                {stickersVisible
                  ? 'Click a sticker on the vault to move it, drag the corner to resize, the top handle to rotate.'
                  : 'Stickers are arranged on a larger screen and stay hidden on phones so they never cover your files.'}
              </p>
            </section>
          )}
        </div>

        <footer className="tc-foot">
          <button onClick={reset} className="tc-link" title="Back to the default look">Reset</button>
          <span className="tc-spacer" />
          <button onClick={onClose} className="tc-btn">Cancel</button>
          <button onClick={save} className="tc-btn primary" disabled={saving || !dirty}>{saving ? 'Saving…' : 'Save'}</button>
        </footer>
      </aside>

      {picker && (
        <MediaPicker
          title={picker === 'background' ? 'Choose a background' : 'Add stickers'}
          multiple={picker === 'sticker'}
          isLocal={isLocal}
          hiddenUnlocked={hiddenUnlocked}
          onPick={picker === 'background' ? pickBackground : addStickers}
          onClose={() => setPicker(null)}
          onSessionExpired={onSessionExpired}
        />
      )}
    </>
  );
};

export default ThemeCustomizer;
