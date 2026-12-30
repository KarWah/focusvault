// App modes
export const MODE = {
  PLANNER: 'planner',
  VAULT: 'vault',
};

// Todo priorities
export const PRIORITY = {
  LOW: 'low',
  MEDIUM: 'medium',
  HIGH: 'high',
  URGENT: 'urgent',
};

// Todo categories
export const CATEGORY = {
  WORK: 'work',
  PERSONAL: 'personal',
  SHOPPING: 'shopping',
  HEALTH: 'health',
  OTHER: 'other',
};

// Secret key combination to open the vault
export const SECRET_KEY_COMBO = {
  ctrlKey: true,
  shiftKey: true,
  key: 'L',
};

// File viewer types
export const FILE_VIEWER_TYPE = {
  TEXT: 'text',
  IMAGE: 'image',
  VIDEO: 'video',
  AUDIO: 'audio',
  PDF: 'pdf',
  UNSUPPORTED: 'unsupported',
};

// MIME type categories
export const MIME_CATEGORIES = {
  text: ['text/plain', 'text/html', 'text/css', 'text/javascript', 'application/json'],
  image: ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/svg+xml'],
  video: ['video/mp4', 'video/webm', 'video/ogg'],
  audio: ['audio/mpeg', 'audio/ogg', 'audio/wav', 'audio/webm'],
  pdf: ['application/pdf'],
};

export function getMimeCategory(mimeType) {
  for (const [category, types] of Object.entries(MIME_CATEGORIES)) {
    if (types.includes(mimeType)) {
      return category;
    }
  }
  return 'unsupported';
}
