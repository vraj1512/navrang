import React, { createContext, useContext, useState, useCallback, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';

const ModalContext = createContext(null);

export const useModal = () => {
  const context = useContext(ModalContext);
  if (!context) {
    throw new Error('useModal must be used within ModalProvider');
  }
  return context;
};

export const ModalProvider = ({ children }) => {
  const [modals, setModals] = useState([]);
  const idCounter = useRef(0);
  const modalRefs = useRef(new Map());

  const openModal = useCallback((content, options = {}) => {
    const id = `modal-${++idCounter.current}`;
    const timestamp = Date.now();
    
    const newModal = {
      id,
      content,
      timestamp,
      options: {
        closeOnBackdrop: options.closeOnBackdrop !== false,
        closeOnEscape: options.closeOnEscape !== false,
        size: options.size || 'md',
        className: options.className || '',
        onClose: options.onClose,
      }
    };
    
    setModals(prev => [...prev, newModal]);
    return id;
  }, []);

  const closeModal = useCallback((id) => {
    setModals(prev => {
      const modal = prev.find(m => m.id === id);
      if (modal) {
        // Check if modal was opened recently (within 600ms)
        const timeOpen = Date.now() - modal.timestamp;
        if (timeOpen < 600) {
          console.log(`[ModalManager] Blocking close for ${id} - only open for ${timeOpen}ms`);
          return prev;
        }
        
        if (modal.options.onClose) {
          modal.options.onClose();
        }
      }
      return prev.filter(m => m.id !== id);
    });
  }, []);

  const closeAllModals = useCallback(() => {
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
    closeAllModals,
    modalCount: modals.length,
  };

  return (
    <ModalContext.Provider value={value}>
      {children}
      <ModalRenderer modals={modals} closeModal={closeModal} />
    </ModalContext.Provider>
  );
};

const ModalRenderer = ({ modals, closeModal }) => {
  // Lock body scroll
  useEffect(() => {
    if (modals.length > 0) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [modals.length]);

  // Handle escape key
  useEffect(() => {
    const handleEscape = (e) => {
      if (e.key === 'Escape' && modals.length > 0) {
        const topModal = modals[modals.length - 1];
        if (topModal.options.closeOnEscape) {
          closeModal(topModal.id);
        }
      }
    };
    
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [modals, closeModal]);

  if (modals.length === 0) return null;

  return createPortal(
    <div className="modal-portal-container">
      {modals.map((modal, index) => (
        <ModalWrapper
          key={modal.id}
          modal={modal}
          zIndex={10000 + index}
          onClose={() => closeModal(modal.id)}
          isTop={index === modals.length - 1}
        />
      ))}
    </div>,
    document.body
  );
};

const ModalWrapper = ({ modal, zIndex, onClose, isTop }) => {
  const backdropRef = useRef(null);
  const contentRef = useRef(null);
  const [isAnimating, setIsAnimating] = useState(true);

  useEffect(() => {
    // Trigger enter animation
    requestAnimationFrame(() => {
      setIsAnimating(false);
    });
  }, []);

  const handleBackdropClick = useCallback((e) => {
    // Only close if clicking the backdrop element directly
    if (e.target === backdropRef.current && modal.options.closeOnBackdrop) {
      const timeOpen = Date.now() - modal.timestamp;
      if (timeOpen >= 600) {
        onClose();
      }
    }
  }, [modal, onClose]);

  const sizeClasses = {
    sm: 'max-w-sm',
    md: 'max-w-md',
    lg: 'max-w-lg',
    xl: 'max-w-xl',
    full: 'max-w-full mx-4',
  };

  return (
    <div
      ref={backdropRef}
      className={`modal-backdrop ${isAnimating ? 'modal-entering' : 'modal-entered'} ${!isTop ? 'modal-inactive' : ''}`}
      style={{ zIndex }}
      onClick={handleBackdropClick}
    >
      <div
        ref={contentRef}
        className={`modal-wrapper ${sizeClasses[modal.options.size]} ${modal.options.className}`}
        onClick={(e) => e.stopPropagation()}
      >
        {modal.content}
      </div>
    </div>
  );
};

// Convenience hook for common modal operations
export const useModalActions = () => {
  const { openModal, closeModal, closeAllModals } = useModal();
  
  const confirm = useCallback((options) => {
    const { title, message, confirmText = 'Confirm', cancelText = 'Cancel', onConfirm, variant = 'danger' } = options;
    
    return new Promise((resolve) => {
      const modalId = openModal(
        <ConfirmModalContent
          title={title}
          message={message}
          confirmText={confirmText}
          cancelText={cancelText}
          variant={variant}
          onConfirm={() => {
            closeModal(modalId);
            onConfirm?.();
            resolve(true);
          }}
          onCancel={() => {
            closeModal(modalId);
            resolve(false);
          }}
        />,
        { size: 'sm', closeOnBackdrop: true }
      );
    });
  }, [openModal, closeModal]);
  
  return { openModal, closeModal, closeAllModals, confirm };
};

const ConfirmModalContent = ({ title, message, confirmText, cancelText, variant, onConfirm, onCancel }) => (
  <div className="modal-confirm">
    <div className={`modal-header ${variant === 'danger' ? 'modal-header-danger' : 'modal-header-success'}`}>
      <h3>{title}</h3>
    </div>
    <div className="modal-body">
      {message.split('\n').map((line, i) => (
        <p key={i}>{line}</p>
      ))}
    </div>
    <div className="modal-footer">
      <button onClick={onCancel} className="btn-cancel">
        {cancelText}
      </button>
      <button onClick={onConfirm} className={`btn-confirm btn-${variant}`}>
        {confirmText}
      </button>
    </div>
  </div>
);

export default ModalProvider;
