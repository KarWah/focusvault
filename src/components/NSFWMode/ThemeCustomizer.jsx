import React, { useState } from 'react';
import CustomFilePicker from './CustomFilePicker';
import './ThemeCustomizer.css';

const ThemeCustomizer = ({ theme, stickers, onSave, onClose, onStickerAdd, onStickerDelete }) => {
  const [activeTab, setActiveTab] = useState('colors');
  const [colors, setColors] = useState(theme.colors);
  const [backgroundImage, setBackgroundImage] = useState(theme.backgroundImage);
  const [backgroundSize, setBackgroundSize] = useState(theme.backgroundSize || 'cover');
  const [backgroundPosition, setBackgroundPosition] = useState(theme.backgroundPosition || 'center center');
  const [showFilePicker, setShowFilePicker] = useState(false);
  const [pickerType, setPickerType] = useState(null); // 'background' or 'sticker'

  const colorFields = [
    { key: 'primary', label: 'Primary', description: 'Buttons, highlights' },
    { key: 'secondary', label: 'Secondary', description: 'Accents, links' },
    { key: 'accent', label: 'Accent', description: 'Special elements' },
    { key: 'background', label: 'Background', description: 'Main background' },
    { key: 'surface', label: 'Surface', description: 'Cards, panels' },
    { key: 'text', label: 'Text', description: 'Primary text color' },
  ];

  const handleColorChange = (key, value) => {
    setColors(prev => ({ ...prev, [key]: value }));
  };

  const handleImportBackground = () => {
    setPickerType('background');
    setShowFilePicker(true);
  };

  const handleClearBackground = () => {
    setBackgroundImage(null);
  };

  const handleImportSticker = () => {
    setPickerType('sticker');
    setShowFilePicker(true);
  };

  const handleFilePickerSelect = async (filePath) => {
    setShowFilePicker(false);
    const result = await window.api.vault.loadImageFromPath(filePath);
    if (result.success) {
      if (pickerType === 'background') {
        setBackgroundImage(result.imageData);
      } else if (pickerType === 'sticker') {
        onStickerAdd(result.imageData);
      }
    }
    setPickerType(null);
  };

  const handleSave = () => {
    onSave({
      colors,
      backgroundImage,
      backgroundSize,
      backgroundPosition
    });
    onClose();
  };

  const handleReset = () => {
    const defaultTheme = {
      colors: {
        primary: '#7c3aed',
        secondary: '#4f46e5',
        accent: '#ec4899',
        background: '#1a1b26',
        surface: '#24283b',
        text: '#c0caf5'
      },
      backgroundImage: null,
      backgroundSize: 'cover',
      backgroundPosition: 'center center'
    };
    setColors(defaultTheme.colors);
    setBackgroundImage(defaultTheme.backgroundImage);
    setBackgroundSize(defaultTheme.backgroundSize);
    setBackgroundPosition(defaultTheme.backgroundPosition);
  };

  return (
    <div className="theme-customizer-overlay" onClick={onClose}>
      <div className="theme-customizer-modal" onClick={e => e.stopPropagation()}>
        <div className="customizer-header">
          <h2>Customize Vault</h2>
          <button onClick={onClose} className="customizer-close-btn">&times;</button>
        </div>

        <div className="customizer-tabs">
          <button
            className={`tab-btn ${activeTab === 'colors' ? 'active' : ''}`}
            onClick={() => setActiveTab('colors')}
          >
            Colors
          </button>
          <button
            className={`tab-btn ${activeTab === 'background' ? 'active' : ''}`}
            onClick={() => setActiveTab('background')}
          >
            Background
          </button>
          <button
            className={`tab-btn ${activeTab === 'stickers' ? 'active' : ''}`}
            onClick={() => setActiveTab('stickers')}
          >
            Stickers
          </button>
        </div>

        <div className="customizer-content">
          {/* COLORS TAB */}
          {activeTab === 'colors' && (
            <div className="colors-panel">
              {colorFields.map(field => (
                <div key={field.key} className="color-field">
                  <div className="color-info">
                    <label>{field.label}</label>
                    <span className="color-description">{field.description}</span>
                  </div>
                  <div className="color-input-wrapper">
                    <input
                      type="color"
                      value={colors[field.key]}
                      onChange={(e) => handleColorChange(field.key, e.target.value)}
                      className="color-picker"
                    />
                    <input
                      type="text"
                      value={colors[field.key]}
                      onChange={(e) => handleColorChange(field.key, e.target.value)}
                      className="color-hex"
                      placeholder="#000000"
                    />
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* BACKGROUND TAB */}
          {activeTab === 'background' && (
            <div className="background-panel">
              <div className="background-preview" style={{
                backgroundImage: backgroundImage ? `url(${backgroundImage})` : 'none',
                backgroundSize: backgroundSize,
                backgroundPosition: backgroundPosition,
                backgroundRepeat: 'no-repeat'
              }}>
                {!backgroundImage && (
                  <div className="no-background">No background image</div>
                )}
              </div>

              <div className="background-actions">
                <button onClick={handleImportBackground} className="action-btn">
                  Upload Image
                </button>
                {backgroundImage && (
                  <button onClick={handleClearBackground} className="action-btn danger">
                    Remove
                  </button>
                )}
              </div>

              {backgroundImage && (
                <>
                  {/* Size options */}
                  <div className="background-option">
                    <label>Size</label>
                    <div className="size-options">
                      <button
                        className={`size-btn ${backgroundSize === 'cover' ? 'active' : ''}`}
                        onClick={() => setBackgroundSize('cover')}
                      >
                        Cover
                      </button>
                      <button
                        className={`size-btn ${backgroundSize === 'contain' ? 'active' : ''}`}
                        onClick={() => setBackgroundSize('contain')}
                      >
                        Contain
                      </button>
                      <button
                        className={`size-btn ${backgroundSize === 'auto' ? 'active' : ''}`}
                        onClick={() => setBackgroundSize('auto')}
                      >
                        Original
                      </button>
                    </div>
                  </div>

                  {/* Position grid */}
                  <div className="background-option">
                    <label>Position</label>
                    <div className="position-grid">
                      {['top left', 'top center', 'top right',
                        'center left', 'center center', 'center right',
                        'bottom left', 'bottom center', 'bottom right'].map(pos => (
                        <button
                          key={pos}
                          className={`position-btn ${backgroundPosition === pos ? 'active' : ''}`}
                          onClick={() => setBackgroundPosition(pos)}
                          title={pos}
                        >
                          <span className="position-dot"></span>
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}

              <p className="background-tip">
                Tip: Use dark or semi-transparent images for best readability
              </p>
            </div>
          )}

          {/* STICKERS TAB */}
          {activeTab === 'stickers' && (
            <div className="stickers-panel">
              <div className="stickers-grid">
                {stickers.map(sticker => (
                  <div key={sticker.id} className="sticker-item">
                    <img src={sticker.imageData} alt="Sticker" />
                    <button
                      onClick={() => onStickerDelete(sticker.id)}
                      className="sticker-delete-btn"
                    >
                      &times;
                    </button>
                  </div>
                ))}
                <button onClick={handleImportSticker} className="add-sticker-btn">
                  + Add Sticker
                </button>
              </div>
              <p className="stickers-tip">
                Drag stickers anywhere on the vault screen after adding them
              </p>
            </div>
          )}
        </div>

        <div className="customizer-footer">
          <button onClick={handleReset} className="reset-btn">
            Reset to Default
          </button>
          <div className="footer-actions">
            <button onClick={onClose} className="cancel-btn">Cancel</button>
            <button onClick={handleSave} className="save-btn">Save Changes</button>
          </div>
        </div>

        {showFilePicker && (
          <CustomFilePicker
            onSelect={handleFilePickerSelect}
            onClose={() => {
              setShowFilePicker(false);
              setPickerType(null);
            }}
            filter="images"
          />
        )}
      </div>
    </div>
  );
};

export default ThemeCustomizer;
