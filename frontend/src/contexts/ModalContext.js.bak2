/**
 * CENTRALIZED MODAL MANAGER
 * Eliminates event propagation issues by managing all modals from a single source
 *
 * Benefits:
 * - No event propagation conflicts (managed outside component tree)
 * - Consistent z-index stacking
 * - Single source of truth for modal state
 * - Automatic backdrop click handling
 */

import React, { createContext, useContext, useState, useCallback, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';

const ModalContext = createContext();

export const useModal = () => {
  const context = useContext(ModalContext);
  if (!context) {
    throw new Error('useModal must be used within ModalProvider');
  }
  return context;
};

/**
 * Modal Provider Component
 * Wraps the entire app to provide modal management
 */
export const ModalProvider = ({ children }) => {
  const [modals, setModals] = useState([]);
  const modalIdCounter = useRef(0);

  /**
   * Open a new modal
   * @param {ReactNode} content - Modal content to display
   * @param {Object} options - Modal configuration
   * @returns {string} modalId - Use this to close the modal
   */
  const openModal = useCallback((content, options = {}) => {
    const modalId = `modal-${modalIdCounter.current++}`;

    const newModal = {
      id: modalId,
      content,
      options: {
        closeOnBackdrop: options.closeOnBackdrop !== false, // default true
        closeOnEscape: options.closeOnEscape !== false, // default true
        title: options.title || '',
        size: options.size || 'md', // sm, md, lg, xl, full
        showCloseButton: options.showCloseButton !== false, // default true
        className: options.className || '',
        onClose: options.onClose
      }
    };

    console.log('🟢 ModalManager: Opening modal', modalId, 'title:', newModal.options.title);

    setModals(prev => [...prev, newModal]);
    return modalId;
  }, []);

  /**
   * Close a specific modal
   * @param {string} modalId - Modal ID returned from openModal
   */
  const closeModal = useCallback((modalId) => {
    console.log('🔴 ModalManager: Closing modal', modalId);

    setModals(prev => {
      const modal = prev.find(m => m.id === modalId);
      if (modal?.options.onClose) {
        modal.options.onClose();
      }
      return prev.filter(m => m.id !== modalId);
    });
  }, []);

  /**
   * Close the topmost modal
   */
  const closeTopModal = useCallback(() => {
    setModals(prev => {
      if (prev.length === 0) return prev;
      const topModal = prev[prev.length - 1];
      if (topModal.options.onClose) {
        topModal.options.onClose();
      }
      return prev.slice(0, -1);
    });
  }, []);

  /**
   * Close all modals
   */
  const closeAllModals = useCallback(() => {
    console.log('🔴 ModalManager: Closing all modals');
    modals.forEach(modal => {
      if (modal.options.onClose) {
        modal.options.onClose();
      }
    });
    setModals([]);
  }, [modals]);

  const value = {
    openModal,
    closeModal,
    closeTopModal,
    closeAllModals,
    activeModals: modals.length
  };

  return (
    <ModalContext.Provider value={value}>
      {children}
      <ModalRenderer modals={modals} closeModal={closeModal} closeTopModal={closeTopModal} />
    </ModalContext.Provider>
  );
};

/**
 * Modal Renderer Component
 * Renders all active modals using portals
 */
const ModalRenderer = ({ modals, closeModal, closeTopModal }) => {
  // Lock body scroll when modals are open
  useEffect(() => {
    if (modals.length > 0) {
      document.body.style.overflow = 'hidden';
      console.log('🔒 Body scroll locked - modals open:', modals.length);
    } else {
      document.body.style.overflow = 'unset';
      console.log('🔓 Body scroll unlocked - no modals');
    }

    return () => {
      document.body.style.overflow = 'unset';
    };
  }, [modals.length]);

  // Handle ESC key for top modal
  useEffect(() => {
    const handleEscape = (e) => {
      if (e.key === 'Escape' && modals.length > 0) {
        const topModal = modals[modals.length - 1];
        if (topModal.options.closeOnEscape) {
          console.log('⌨️ ESC pressed - closing top modal');
          closeTopModal();
        }
      }
    };

    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [modals, closeTopModal]);

  if (modals.length === 0) return null;

  const modalElements = modals.map((modal, index) => (
    <ModalElement
      key={modal.id}
      modal={modal}
      zIndex={10000 + index}
      closeModal={closeModal}
      isTopModal={index === modals.length - 1}
    />
  ));

  return createPortal(modalElements, document.body);
};

/**
 * Individual Modal Element
 */
const ModalElement = ({ modal, zIndex, closeModal, isTopModal }) => {
  const backdropRef = useRef(null);
  const justOpenedRef = useRef(true);

  // Protection window to prevent instant close
  useEffect(() => {
    justOpenedRef.current = true;
    const timer = setTimeout(() => {
      justOpenedRef.current = false;
      console.log('✅ Modal ready for interactions:', modal.id);
    }, 500);
    return () => clearTimeout(timer);
  }, [modal.id]);

  const handleBackdropClick = (e) => {
    // Only process clicks if this is the top modal
    if (!isTopModal) {
      console.log('⚠️ Not top modal - ignoring click');
      return;
    }

    // Protection window
    if (justOpenedRef.current) {
      console.log('🚫 Modal just opened - ignoring click');
      return;
    }

    // Only close if clicking backdrop directly
    if (modal.options.closeOnBackdrop && e.target === backdropRef.current) {
      console.log('🔴 Backdrop clicked - closing modal:', modal.id);
      closeModal(modal.id);
    }
  };

  const handleClose = (e) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    console.log('❌ Close button clicked - closing modal:', modal.id);
    closeModal(modal.id);
  };

  // Size classes
  const sizeClasses = {
    sm: 'max-w-sm',
    md: 'max-w-md',
    lg: 'max-w-lg',
    xl: 'max-w-xl',
    full: 'max-w-full mx-4'
  };

  return (
    <div
      ref={backdropRef}
      className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      style={{ zIndex }}
      onClick={handleBackdropClick}
      onMouseDown={(e) => {
        // Prevent default only if clicking modal content
        if (e.target !== backdropRef.current) {
          e.stopPropagation();
        }
      }}
    >
      <div
        className={`bg-white dark:bg-gray-800 rounded-lg shadow-2xl ${sizeClasses[modal.options.size]} w-full max-h-[90vh] overflow-y-auto ${modal.options.className}`}
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* Header with close button */}
        {(modal.options.title || modal.options.showCloseButton) && (
          <div className="sticky top-0 bg-gradient-to-r from-blue-600 to-blue-700 p-4 flex justify-between items-center z-10 rounded-t-lg">
            <h3 className="text-lg font-bold text-white">
              {modal.options.title}
            </h3>
            {modal.options.showCloseButton && (
              <button
                onClick={handleClose}
                type="button"
                className="p-2 rounded-lg bg-white/20 hover:bg-white/30 text-white transition-colors"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            )}
          </div>
        )}

        {/* Modal content */}
        <div className="p-6" onClick={(e) => e.stopPropagation()}>
          {modal.content}
        </div>
      </div>
    </div>
  );
};

export default ModalProvider;
