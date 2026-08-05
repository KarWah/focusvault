# Dual-Mode Vault - Implementation Plan

## Phase 1: Foundation ✅ (COMPLETED)
- [x] Project scaffolding
- [x] Electron main process with IPC handlers
- [x] Database schema and operations
- [x] React app structure with mode switching
- [x] Theme system (SFW/NSFW modes)
- [x] Authentication system with encryption
- [x] Common components (Modal, PasswordPrompt)

## Phase 2: SFW Mode - TODO List & Productivity Features

### 2.1 Core Task Management
- [ ] Task creation with title, description, priority
- [ ] Task editing and deletion
- [ ] Task completion toggle
- [ ] Task categories (work, personal, shopping, health, other)
- [ ] Priority levels (low, medium, high, urgent) with visual indicators

### 2.2 Calendar Integration
- [ ] Calendar component using react-calendar
- [ ] Display tasks on specific dates
- [ ] Date picker for task due dates
- [ ] Visual indicators for days with tasks
- [ ] Month/week/day views

### 2.3 Task Organization & Filtering
- [ ] Filter by category
- [ ] Filter by priority
- [ ] Filter by completion status
- [ ] Sort by due date, priority, creation date
- [ ] Search functionality

### 2.4 UI/UX Enhancements
- [ ] Task list with smooth animations
- [ ] Drag-and-drop reordering
- [ ] Quick-add task input
- [ ] Task detail view/modal
- [ ] Statistics dashboard (tasks completed, pending, overdue)

### 2.5 Data Persistence
- [ ] Auto-save on changes
- [ ] Loading states
- [ ] Error handling

## Phase 3: NSFW Mode - Encrypted File Vault

### 3.1 File Management
- [ ] File import with encryption
- [ ] File list/grid view
- [ ] File metadata display (name, size, type, date)
- [ ] File search and filtering
- [ ] File deletion with confirmation

### 3.2 File Viewing
- [ ] Text file viewer
- [ ] Image viewer with zoom/pan
- [ ] Video player
- [ ] Audio player
- [ ] PDF viewer (basic)
- [ ] Unsupported file type message

### 3.3 UI/UX Features
- [ ] File thumbnail generation (for images)
- [ ] File preview on hover
- [ ] Grid/list view toggle
- [ ] File sorting options
- [ ] Batch operations (select multiple, delete multiple)

### 3.4 Security Features
- [ ] Session timeout after inactivity
- [ ] Secure file deletion
- [ ] Password strength requirements
- [ ] Password change functionality

## Phase 4: Testing & Polish

### 4.1 Testing
- [ ] Test file encryption/decryption
- [ ] Test password authentication
- [ ] Test mode switching
- [ ] Test all file types
- [ ] Test database operations
- [ ] Test error scenarios

### 4.2 Performance
- [ ] Optimize large file handling
- [ ] Lazy loading for file lists
- [ ] Database query optimization

### 4.3 Polish
- [ ] Smooth transitions between modes
- [ ] Keyboard shortcuts documentation
- [ ] Loading spinners and progress indicators
- [ ] Toast notifications for actions
- [ ] Responsive design

## Technical Notes

### Security Considerations
- Master password uses PBKDF2 with 100,000 iterations
- AES-256-GCM for file encryption
- Session key stored only in memory
- No encryption key persistence to disk

### Database Schema
```sql
-- todos table
id, title, description, completed, priority, dueDate, category, createdAt, updatedAt

-- encrypted_files table
id, name, mimeType, size, encryptedData, createdAt

-- settings table
key, value (stores passwordHash and salt)
```

### Key Shortcuts
- `Ctrl+Shift+L` - Toggle between SFW and NSFW modes

### File Size Limits
- Consider adding file size limits for performance
- Recommend max 50MB per file for smooth performance

### Future Enhancements (Post-MVP)
- File export/download
- File sharing (encrypted)
- Cloud backup integration
- Mobile app
- Browser extension
- Multiple vaults
- File tagging
- Advanced search
- File versioning
- Trash/recycle bin
