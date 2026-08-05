# Dual-Mode Vault

A secure, dual-mode desktop application combining a professional TODO list manager with an encrypted file vault.

## Features

### SFW Mode: Task Manager
- **Full-featured TODO list** with task creation, editing, and deletion
- **Calendar integration** with visual indicators for task due dates
- **Smart filtering** by priority, category, status, and date
- **Search functionality** to quickly find tasks
- **Priority levels**: Low, Medium, High, Urgent
- **Categories**: Work, Personal, Shopping, Health, Other
- **Statistics dashboard** showing completion rate and task analytics
- **Clean, professional interface** perfect for productivity

### NSFW Mode: Encrypted File Vault
- **Military-grade encryption** using AES-256-GCM
- **Secure file storage** with password protection
- **File browser** with grid and list view modes
- **Universal file support** for images, videos, audio, PDFs, text files, and more
- **In-app file viewer** for supported file types
- **Search functionality** to find files quickly
- **Dark, stylized interface** for privacy

## Security Features

- **PBKDF2 key derivation** with 100,000 iterations
- **Master password protection** for the vault
- **Session-based encryption keys** (never stored to disk)
- **Secure file encryption** with individual IV and authentication tags
- **Encrypted local database** using electron-store

## Installation

### Prerequisites
- Node.js (v14 or higher)
- npm or yarn

### Setup
```bash
# Install dependencies
npm install

# Start development mode
npm run dev

# Build production bundle
npm run build

# Package for distribution
npm run package
```

## Usage

### Starting the Application
```bash
npm run dev
```

This will:
1. Start the webpack development server
2. Launch the Electron application
3. Open the Task Manager in SFW mode

### Mode Switching

**Keyboard Shortcut**: `Ctrl + Shift + L`

- **From SFW → NSFW**: Press `Ctrl+Shift+L` to open the password prompt
  - First time: Create a master password (min 8 characters)
  - Subsequent times: Enter your master password
- **From NSFW → SFW**: Press `Ctrl+Shift+L` or click "Lock Vault"

### Task Manager (SFW Mode)

#### Creating Tasks
1. Click the "+ Add Task" button
2. Fill in the task details:
   - Title (required)
   - Description (optional)
   - Priority level
   - Category
   - Due date
3. Click "Create Task"

#### Managing Tasks
- **Complete**: Check the checkbox next to a task
- **Edit**: Click the "Edit" button on any task
- **Delete**: Click the "Delete" button (with confirmation)
- **Filter**: Use the dropdown filters or search bar
- **Calendar**: Click a date to filter tasks by due date

#### Calendar Features
- View tasks by date
- Visual indicators show number of tasks per day
- Click a date to filter tasks
- Click again to clear the filter

### File Vault (NSFW Mode)

#### Importing Files
1. Click "+ Import File"
2. Select any file from your system
3. The file will be encrypted and stored securely

#### Viewing Files
- **Grid view**: Click any file card
- **List view**: Click the "View" button
- Supported file types open in the built-in viewer:
  - Images (JPG, PNG, GIF, WebP, SVG)
  - Videos (MP4, WebM, OGG)
  - Audio (MP3, OGG, WAV, WebM)
  - Text files (TXT, HTML, CSS, JS, JSON)
  - PDFs

#### Managing Files
- **Search**: Use the search bar to find files by name
- **View modes**: Toggle between grid and list view
- **Delete**: Click "Delete" with confirmation prompt

## Technical Architecture

### Stack
- **Frontend**: React 18
- **Desktop**: Electron 27
- **Bundler**: Webpack 5
- **Database**: electron-store (encrypted JSON)
- **Encryption**: Node.js crypto module
- **Calendar**: react-calendar
- **Date handling**: date-fns

### Project Structure
```
todo/
├── electron/                   # Electron main process
│   ├── main.js                # Main process with IPC handlers
│   ├── preload.js            # Secure IPC bridge
│   └── database.js           # Database operations
├── src/                       # React application
│   ├── components/
│   │   ├── SFWMode/          # Task manager components
│   │   ├── NSFWMode/         # File vault components
│   │   └── common/           # Shared components
│   ├── styles/               # CSS themes
│   ├── utils/                # Utilities and constants
│   ├── App.jsx               # Main app component
│   └── index.js              # React entry point
├── public/                    # Static files
└── package.json              # Dependencies and scripts
```

### Encryption Details

#### Password Security
- PBKDF2 with SHA-512, 100,000 iterations
- Random 16-byte salt per user
- 64-byte hash for authentication
- 32-byte derived key for AES encryption

#### File Encryption
- Algorithm: AES-256-GCM
- Random 16-byte IV per file
- Authentication tag for integrity
- Encrypted data stored as hex strings

### Database Schema

```javascript
// TODOs
{
  id: number,
  title: string,
  description: string,
  completed: boolean,
  priority: 'low' | 'medium' | 'high' | 'urgent',
  dueDate: string (ISO date),
  category: string,
  createdAt: string (ISO timestamp),
  updatedAt: string (ISO timestamp)
}

// Encrypted Files
{
  id: number,
  name: string,
  mimeType: string,
  size: number (bytes),
  encryptedData: string (JSON with iv, authTag, data),
  createdAt: string (ISO timestamp)
}

// Settings
{
  passwordHash: string,
  salt: string
}
```

## Development

### Scripts
- `npm run start` - Start webpack dev server
- `npm run build` - Build production bundle
- `npm run electron` - Run Electron app
- `npm run dev` - Run both dev server and Electron
- `npm run package` - Package app for distribution

### Environment
- Development: Uses `http://localhost:8080`
- Production: Uses bundled files from `dist/`

## Security Considerations

⚠️ **IMPORTANT**:
- **Password cannot be recovered** if lost
- **Backup your data** regularly
- The app stores data locally in:
  - Linux: `~/.config/dual-mode-vault/`
  - macOS: `~/Library/Application Support/dual-mode-vault/`
  - Windows: `%APPDATA%\dual-mode-vault\`

## Building for Production

### Linux
```bash
npm run package
```
Generates:
- AppImage: `release/DualModeVault-{version}.AppImage`
- DEB package: `release/dual-mode-vault_{version}_amd64.deb`

### Cross-platform
Update `package.json` build configuration for other platforms.

## Troubleshooting

### Issue: Application won't start
- Ensure Node.js is installed: `node --version`
- Delete `node_modules` and reinstall: `rm -rf node_modules && npm install`
- Check port 8080 is not in use

### Issue: Can't switch to NSFW mode
- Ensure you press exactly `Ctrl+Shift+L`
- Check the browser console for errors (F12 in dev mode)

### Issue: Files won't decrypt
- Verify you're entering the correct password
- Password is case-sensitive
- Cannot recover files if password is lost

## License

MIT

## Credits

Built with React, Electron, and ❤️
