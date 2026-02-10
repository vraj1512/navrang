# Navrang Jewellers ERP - Frontend Architecture

## Technology Stack

### Core Framework
- **React** v19.0.0 - Modern UI library
- **React Router DOM** v7.9.4 - Client-side routing
- **Create React App (CRA)** - Build tooling
- **CRACO** v7.1.0 - CRA configuration override

### Styling & UI
- **TailwindCSS** v3.4.17 - Utility-first CSS framework
  - Autoprefixer, PostCSS
  - `tailwind-merge`, `tailwindcss-animate`
  - `class-variance-authority` - Variant management
  - `clsx` - Conditional classes
- **Radix UI** - Headless component primitives (33 packages)
  - Dialogs, dropdowns, tooltips, tabs, etc.
  - Accessibility-first components
- **Lucide React** - Icon library
- **Framer Motion** v12.27.1 - Animations
- **next-themes** - Dark mode support

### State Management
- **Zustand** v5.0.10 - Lightweight state management
- **React Context API** - 2 contexts
  - `AuthContext` - Authentication state
  - `ModalContext` - Modal management

### Form Management
- **React Hook Form** v7.56.2 - Form validation
- **Zod** v3.24.4 - Schema validation
- **@hookform/resolvers** - Form + Zod integration

### Data Display
- **@tanstack/react-table** v8.21.3 - Advanced tables
- **Recharts** v3.5.1 - Charts and analytics
- **react-big-calendar** v1.19.4 - Calendar views
- **react-day-picker** v8.10.1 - Date picker

### Media & Files
- **html2canvas** v1.4.1 - Screenshot/PDF generation
- **jspdf** v3.0.4 - PDF generation
- **browser-image-compression** v2.0.2 - Image optimization
- **react-dropzone** v14.3.8 - File upload
- **qrcode.react** v4.2.0 - QR code generation

### Mobile Experience
- **react-pull-to-refresh** v2.0.1 - Pull-to-refresh
- **react-simple-pull-to-refresh** v1.3.3 - Alternative PTR
- **react-swipeable** v7.0.2 - Swipe gestures
- **vaul** v1.1.2 - Bottom sheets/drawers

### External Integrations
- **Axios** v1.12.2 - HTTP client
- **OneSignal** - Push notifications (web SDK)
- **@simplewebauthn/browser** v10.0.0 - Biometric auth
- **Sonner** v2.0.3 - Toast notifications
- **js-cookie** v3.0.5 - Cookie management

### Utilities
- **date-fns** v3.6.0 - Date manipulation
- **input-otp** v1.4.2 - OTP inputs
- **cmdk** v1.1.1 - Command palette
- **embla-carousel-react** v8.6.0 - Carousels
- **react-resizable-panels** v3.0.1 - Resizable layouts

## Application Structure

### Root-Level Files
- `App.js` (18.5KB) - Main application component
  - Route definitions (41 pages)
  - Lazy loading for all pages
  - Auth provider wrapper
  - OneSignal initialization
  - Biometric setup modal
  - Toast notification system
- `App.css` (8.6KB) - Global styles
- `index.js` - React entry point
- `index.css` (7.2KB) - Base styles

### Pages (41 files)

#### Main Dashboard & Core
- `Dashboard.js` (18.5KB) - Main landing page
- `Module1Dashboard.js` - Supplier management dashboard
- `Login` (in `/auth` directory)

#### Customer Management
- `CustomersPage.js` - Customer CRUD
- `CustomerInstallments.js` (63KB) - OLD version
- `CustomerInstallments/` - NEW redesigned version (subdirectory)
  - 3 component files
- `CustomerDebits.js` (13.6KB) - Debit tracking
- `PaymentReminders.js` (12.9KB) - Reminder management
- `TrackOrder.js` (12.5KB) - Public customer portal (Phase 18)

#### Order Management System (10 files in `/orders`)
- `OrderHub.js` - Visual hub for all 15 phases
- `OrderDashboard.js` - Order analytics
- `OrderList.js` - Browse all orders
- `OrderDetail.js` - Single order view
- `OrderForm.js` - Manual order entry
- `VoiceOrderEntry.js` - 🎤 AI voice orders
- `ScanOrderEntry.js` - 📷 OCR scan orders
- `OrderTemplates.js` - Template library (Phase 16)
- `OrderTemplateForm.js` - Template CRUD (Phase 16)
- Additional order management files

#### Supplier Management
- `SupplierMaster.js` (34.5KB) - Supplier CRUD
- `JewelleryEntry.js` (81KB - **LARGEST PAGE**) - Product catalog
- `SupplierReturnForm.js` (21.5KB) - Return processing

#### Financial Operations
- `LedgerView.js` (61KB) - Financial ledger
  - `LedgerView.js.bak` (59KB) - Backup version
- `MasterLedgerAnalytics.js` (28.4KB) - Analytics
- `SettlementForm.js` (42.4KB) - Settlement processing
- `JewelleryCard.js` (16.9KB) - Product cards

#### Inventory
- `GoldInventory.js` (12.2KB) - Stock management
- `GoldRatesPage.js` (8KB) - Gold rate tracking

#### Admin Tools
- `UserManagement.js` (35.4KB) - User administration
- `NotificationCenter.js` (74KB - **2ND LARGEST PAGE**) - Notifications
- `DataManagement.js` (24.8KB) - ⚠️ Data operations
- `R2ImageManager.js` (18.2KB) - File storage manager
- `PurgeModule.js` (13.9KB) - Data cleanup
- `ReportsPage.js` (29.3KB) - Report generation
- `ExportCenterPage.js` (6.3KB) - Data exports

#### Configuration
- `ModuleSettingsPage.js` (4.6KB) - Module access control
- `AIConfigPage.js` (5.8KB) - AI service config
- `APIHealthPage.js` (7.1KB) - Health monitoring

### Features (33 files in 5 subdirectories)

Organized by business domain:

#### `/features/customers` (10 files)
- Customer-specific business logic
- Forms, validations, utilities

#### `/features/installments` (12 files)
- Installment scheduling
- Payment tracking
- Financial calculations

#### `/features/debits` (1 file)
- Debit transaction management

#### `/features/reminders` (2 files)
- Reminder scheduling
- Notification triggers

#### `/features/vouchers` (8 files)
- Voucher generation
- Receipt management
- PDF generation

### Components (106 files + subdirectories)

#### Root-Level Components (16 files)
- `Header.js` (7KB) - App header
- `BottomNavigation.js` - Mobile navigation
- `BiometricSettings.js` (7.6KB) - Biometric management
- `BiometricSetupModal.js` (10KB) - Passkey enrollment
- `BulkEntryHelper.js` (16.6KB) - Bulk data entry
- `ConfirmDialog.jsx` - Confirmation dialogs
- `DashboardNotifications.js` (20.7KB) - Dashboard alerts
- `ErrorBoundary.js` - Error handling
- `GlobalSearch.js` (9.8KB) - Search functionality
- `ImageBrowser.js` (6.8KB) - Image gallery
- `ImageModal.js` - Image preview
- `NotificationSystem.js` (17.3KB) - Notification display
- `PageLoader.js` - Loading spinner
- `Pagination.js` (6KB) - Table pagination
- `SplashScreen.js` - App loading screen

#### Component Subdirectories (6 categories)
- `/components/ui` - **64 files** - Radix UI wrappers & custom components
- `/components/dashboard` (6 files) - Dashboard widgets
- `/components/customer-installments` (12 files) - Installment components
- `/components/installments` (3 files) - Installment utilities
- `/components/ledger` (3 files) - Ledger components
- `/components/ai` (2 files) - AI service components

### State Management

#### Contexts (2 files)
- `AuthContext.js` (6.4KB)
  - User authentication state
  - Login/logout handlers
  - JWT token management
  - Biometric authentication
- `ModalContext.js` (7.9KB)
  - Global modal state
  - Modal queue management

#### Custom Hooks (2 files)
- `useCustomerData.js` (12.9KB) - Customer data fetching
- `use-toast.js` (3.1KB) - Toast notifications

**Note**: Zustand stores not found by file pattern search - may be embedded in contexts or feature files.

### Utilities (14 files)

- `api.js` (5.6KB) - Axios configuration & interceptors
- `designSystem.js` (5KB) - Design tokens & theme
- `imageUpload.js` (6.5KB) - Image upload handling
- `imageUtils.js` (3.4KB) - Image processing
- `mobileUtils.js` (7.8KB) - Mobile detection & PWA
- `notificationScheduler.js` (11.2KB) - Reminder scheduling
  - `notificationScheduler.js.bak` (11.5KB) - Backup
- `notifications.js` (12.3KB) - Push notification logic
- `numberToWords.js` (1.8KB) - Number formatting
- `orderCalculations.js` (9KB) - Order math
- `r2Images.js` (5.6KB) - Cloudflare R2 integration
- `voucherGenerator.js` (7KB) - Receipt generation
- `webauthn.js` (9.2KB) - Biometric auth client
- `whatsappIntegration.js` (9.2KB) - WhatsApp messaging

## Routing Architecture

### Route Protection
- `ProtectedRoute` component in `/auth`
- **Role-based access**: `admin`, `staff`
- **Module-based access**: Granular permissions per feature
  - Examples: `orders`, `installments`, `inventory`, `reports`, etc.

### Public Routes
- `/login` - Login page
- `/track-order` - Customer portal (Phase 18)

### Protected Routes (38 routes)

**Main Dashboard**
- `/` or `/dashboard` - Main hub

**Supplier & Inventory**
- `/suppliers` - Supplier dashboard
- `/supplier-master` - Supplier CRUD
- `/jewellery-entry` - Product catalog (module: jewellery)
- `/supplier-returns` - Return processing (roles: admin, staff)
- `/inventory` - Gold inventory (module: inventory)

**Financial**
- `/ledger` - Ledger view (module: ledger)
- `/master-ledger-analytics` - Analytics
- `/settlement` - Settlements (module: settlements)
- `/customer-debits` - Debit tracking (module: customers)
- `/payment-reminders` - Reminders (roles: admin, staff)

**Customer Management**
- `/customers` - Customer CRUD (module: customers)
- `/customer-installments` - OLD installment tracker (module: installments)
- `/customer-installments-v2` - NEW redesigned version (module: installments)
- `/jewellery-card` - Product display (roles: admin, staff)

**Order System (10 routes)**
- `/orders/hub` - Visual phase hub
- `/orders/dashboard` - Analytics
- `/orders` - Order list
- `/orders/:id` - Order detail
- `/orders/new` - Create order
- `/orders/:id/edit` - Edit order
- `/orders/voice` - 🎤 Voice entry
- `/orders/scan` - 📷 Scan entry
- `/orders/templates` - Template library
- `/orders/templates/create`, `/orders/templates/edit/:id` - Template CRUD

**Admin Tools**
- `/users` - User management (admin only)
- `/notifications` - Notification center (admin only)
- `/data-management` - ⚠️ Danger zone (admin only)
- `/r2-images` - File manager (admin only)
- `/reports` - Report generation (module: reports)
- `/export-center` - Data exports (admin only)
- `/module-settings` - Module access (admin only)
- `/ai-config` - AI config (admin only)
- `/api-health` - Health status (admin only)
- `/purge` - Data purge (admin only)
- `/gold-rates` - Rate management (admin only)

### Lazy Loading
- **ALL pages** are lazy-loaded via `React.lazy()`
- Suspense fallback: `PageLoader` component
- Improves initial load time

## External Service Integration

### OneSignal (Push Notifications)
- Native Web SDK initialization
- `OneSignalDeferred` pattern (recommended)
- Service worker: `OneSignalSDKWorker.js`
- Configured via `REACT_APP_ONESIGNAL_APP_ID`

### WebAuthn (Biometric Login)
- Face ID / Touch ID / Passkey support
- Client: `@simplewebauthn/browser`
- Utilities: `webauthn.js`
- Components: `BiometricSetupModal`, `BiometricSettings`
- Event-driven: `biometric-prompt-needed` custom event

### Cloudflare R2 (File Storage)
- Utility: `r2Images.js`
- Manager: `R2ImageManager` page
- Image optimization: `browser-image-compression`
- Image processing: `imageUtils.js`, `imageUpload.js`

### WhatsApp Integration
- Utility: `whatsappIntegration.js`
- Backend-driven via API

### AI Services (Phase 13 & 14)
- Voice order entry (OpenAI/Google Speech)
- Scan order entry (OCR/Vision AI)
- Configuration: `AIConfigPage`
- Components: `/components/ai`

## Mobile-First Features

### Progressive Web App (PWA)
- Utilities: `mobileUtils.js`
- Service worker support
- Installable app experience

### Mobile UX
- Bottom navigation: `BottomNavigation.js`
- Pull-to-refresh: 2 libraries available
- Swipe gestures: `react-swipeable`
- Touch-optimized: Radix UI components
- Safe area insets: iOS notch/home indicator support

### Responsive Design
- TailwindCSS mobile-first breakpoints
- Adaptive layouts
- Touch-friendly tap targets

## Toast Notification System

- Library: **Sonner**
- Position: Top-right
- Duration: 3 seconds
- Rich colors, close button
- Dark mode support
- Safe area insets for iOS
- Custom styling per type (success, error, warning, info)

## Known Issues to Investigate

Based on file structure:

1. **Backup Files Present**:
   - `CustomerInstallments.js.bak` (51KB)
   - `LedgerView.js.bak` (59KB)
   - `notificationScheduler.js.bak` (11.5KB)
   - Suggests recent major refactors or rollbacks

2. **Dual Versions**:
   - Customer Installments: OLD (single file) vs V2 (subdirectory)
   - Both routes active - migration incomplete?

3. **Large Files** (Potential performance/maintainability issues):
   - `JewelleryEntry.js` - 81KB
   - `NotificationCenter.js` - 74KB
   - `CustomerInstallments.js` - 63KB
   - `LedgerView.js` - 61KB
   - May benefit from code splitting

## Environment Configuration

Required environment variables:
- `REACT_APP_BACKEND_URL` - API base URL
- `REACT_APP_ONESIGNAL_APP_ID` - Push notifications (optional)

## Build Configuration

- **CRACO** for CRA customization (`craco.config.js`)
- **TailwindCSS** config with custom theme
- **PostCSS** for CSS processing
- **jsconfig.json** - Path aliases (`@/` prefix)
- **components.json** - Radix UI config

## Next Steps for Analysis

1. ✅ Frontend architecture mapped
2. [ ] Examine backup file diffs (identify what changed)
3. [ ] Review large file refactoring opportunities
4. [ ] Test critical user flows
5. [ ] Identify state management patterns
6. [ ] Bug hunting in business logic
