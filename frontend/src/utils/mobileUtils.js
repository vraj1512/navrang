/**
 * 📱 MOBILE UTILITIES
 * Keyboard detection, haptic feedback, and mobile optimizations
 * For iPhone 16 Pro Max, iPhone 12 Pro Max, Samsung S22 Ultra
 */

// 🎯 Haptic Feedback - Works on iOS & Android
export const hapticFeedback = {
  // Light tap (10ms) - for buttons, toggles
  light: () => {
    if (navigator.vibrate) {
      navigator.vibrate(10);
    }
  },

  // Medium tap (20ms) - for success actions
  medium: () => {
    if (navigator.vibrate) {
      navigator.vibrate(20);
    }
  },

  // Strong tap (30ms) - for errors, important actions
  strong: () => {
    if (navigator.vibrate) {
      navigator.vibrate(30);
    }
  },

  // Success pattern - for completed actions
  success: () => {
    if (navigator.vibrate) {
      navigator.vibrate([10, 50, 10]);
    }
  },

  // Error pattern - for failures
  error: () => {
    if (navigator.vibrate) {
      navigator.vibrate([30, 100, 30]);
    }
  },

  // Warning pattern
  warning: () => {
    if (navigator.vibrate) {
      navigator.vibrate([20, 50, 20]);
    }
  }
};

// ⌨️ iOS Keyboard Detection & Fix
export class KeyboardManager {
  constructor() {
    this.isKeyboardOpen = false;
    this.originalHeight = window.innerHeight;
    this.init();
  }

  init() {
    // Method 1: Visual Viewport API (best for iOS)
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', this.handleViewportResize.bind(this));
    }

    // Method 2: Focus/Blur on input elements
    document.addEventListener('focusin', this.handleFocusIn.bind(this));
    document.addEventListener('focusout', this.handleFocusOut.bind(this));

    // Method 3: Window resize (fallback)
    window.addEventListener('resize', this.handleWindowResize.bind(this));
  }

  handleViewportResize() {
    const currentHeight = window.visualViewport.height;
    const heightDiff = this.originalHeight - currentHeight;

    // Keyboard is open if viewport shrinks by more than 150px
    if (heightDiff > 150) {
      this.onKeyboardOpen();
    } else {
      this.onKeyboardClose();
    }
  }

  handleFocusIn(e) {
    const target = e.target;
    if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') {
      setTimeout(() => {
        this.onKeyboardOpen();

        // Scroll input into view (iOS fix)
        if (target.scrollIntoView) {
          target.scrollIntoView({
            behavior: 'smooth',
            block: 'center',
            inline: 'nearest'
          });
        }
      }, 300); // Wait for keyboard animation
    }
  }

  handleFocusOut(e) {
    const target = e.target;
    if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') {
      setTimeout(() => {
        this.onKeyboardClose();
      }, 300);
    }
  }

  handleWindowResize() {
    // Secondary detection method
    const currentHeight = window.innerHeight;
    const heightDiff = this.originalHeight - currentHeight;

    if (heightDiff > 150 && !this.isKeyboardOpen) {
      this.onKeyboardOpen();
    } else if (heightDiff < 50 && this.isKeyboardOpen) {
      this.onKeyboardClose();
    }
  }

  onKeyboardOpen() {
    if (!this.isKeyboardOpen) {
      this.isKeyboardOpen = true;
      document.body.classList.add('keyboard-open');

      // Emit custom event
      window.dispatchEvent(new CustomEvent('keyboardOpen'));

      console.log('📱 Keyboard opened');
    }
  }

  onKeyboardClose() {
    if (this.isKeyboardOpen) {
      this.isKeyboardOpen = false;
      document.body.classList.remove('keyboard-open');

      // Emit custom event
      window.dispatchEvent(new CustomEvent('keyboardClose'));

      // Scroll to top of page (fixes iOS stuck scroll)
      window.scrollTo({ top: 0, behavior: 'smooth' });

      console.log('📱 Keyboard closed');
    }
  }

  destroy() {
    if (window.visualViewport) {
      window.visualViewport.removeEventListener('resize', this.handleViewportResize);
    }
    document.removeEventListener('focusin', this.handleFocusIn);
    document.removeEventListener('focusout', this.handleFocusOut);
    window.removeEventListener('resize', this.handleWindowResize);
  }
}

// 📱 Mobile Device Detection
export const isMobile = {
  iOS: () => {
    return /iPhone|iPad|iPod/.test(navigator.userAgent) && !window.MSStream;
  },

  Android: () => {
    return /Android/.test(navigator.userAgent);
  },

  any: () => {
    return isMobile.iOS() || isMobile.Android();
  },

  iPhone: () => {
    return /iPhone/.test(navigator.userAgent);
  },

  // Specific model detection
  isNotchDevice: () => {
    // iPhone X and newer have notches
    const iOS = isMobile.iOS();
    if (!iOS) return false;

    const height = Math.max(window.screen.height, window.screen.width);
    const width = Math.min(window.screen.height, window.screen.width);

    // Common notch device resolutions
    const notchSizes = [
      {w: 375, h: 812}, // iPhone X, XS, 11 Pro, 12 Mini, 13 Mini
      {w: 390, h: 844}, // iPhone 12, 12 Pro, 13, 13 Pro, 14
      {w: 414, h: 896}, // iPhone XR, XS Max, 11, 11 Pro Max
      {w: 428, h: 926}, // iPhone 12 Pro Max, 13 Pro Max, 14 Plus
      {w: 430, h: 932}, // iPhone 14 Pro, 14 Pro Max, 15 Pro, 15 Pro Max, 16 Pro, 16 Pro Max
    ];

    return notchSizes.some(size =>
      (width === size.w && height === size.h) ||
      (width === size.h && height === size.w)
    );
  }
};

// 🎨 Optimize input for mobile keyboards
export const optimizeInputForMobile = (inputElement, type = 'text') => {
  if (!inputElement) return;

  const optimizations = {
    phone: {
      type: 'tel',
      inputmode: 'tel',
      pattern: '[0-9]*',
      autocomplete: 'tel'
    },
    email: {
      type: 'email',
      inputmode: 'email',
      autocomplete: 'email'
    },
    number: {
      type: 'number',
      inputmode: 'numeric',
      pattern: '[0-9]*'
    },
    decimal: {
      type: 'number',
      inputmode: 'decimal',
      step: '0.01'
    },
    url: {
      type: 'url',
      inputmode: 'url',
      autocomplete: 'url'
    },
    search: {
      type: 'search',
      inputmode: 'search'
    }
  };

  const config = optimizations[type] || {};

  Object.keys(config).forEach(attr => {
    inputElement.setAttribute(attr, config[attr]);
  });

  // Prevent zoom on focus (iOS)
  if (isMobile.iOS()) {
    const fontSize = window.getComputedStyle(inputElement).fontSize;
    const fontSizeNum = parseFloat(fontSize);
    if (fontSizeNum < 16) {
      inputElement.style.fontSize = '16px';
    }
  }
};

// 🚀 Initialize all mobile optimizations
export const initMobileOptimizations = () => {
  console.log('📱 Initializing mobile optimizations...');

  // Start keyboard manager
  const keyboardManager = new KeyboardManager();

  // Log device info
  console.log('Device: iOS?', isMobile.iOS(), 'Android?', isMobile.Android());
  console.log('Notch device?', isMobile.isNotchDevice());

  // Prevent double-tap zoom on iOS
  let lastTouchEnd = 0;
  document.addEventListener('touchend', (event) => {
    const now = Date.now();
    if (now - lastTouchEnd <= 300) {
      event.preventDefault();
    }
    lastTouchEnd = now;
  }, { passive: false });

  // Fix iOS viewport height on orientation change
  const setVH = () => {
    const vh = window.innerHeight * 0.01;
    document.documentElement.style.setProperty('--vh', `${vh}px`);
  };

  setVH();
  window.addEventListener('resize', setVH);
  window.addEventListener('orientationchange', () => {
    setTimeout(setVH, 100);
  });

  console.log('✅ Mobile optimizations initialized');

  return keyboardManager;
};

// Export default for convenience
export default {
  hapticFeedback,
  KeyboardManager,
  isMobile,
  optimizeInputForMobile,
  initMobileOptimizations
};
