import React from 'react';
import { User, Phone, MapPin } from 'lucide-react';
import { motion } from 'framer-motion';
import './CustomerCard.css';

const CustomerCard = ({ customer, isSelected, onClick }) => {
  return (
    <motion.div
      className={`customer-card ${isSelected ? 'customer-card-selected' : ''}`}
      onClick={onClick}
      whileHover={{ scale: 1.02 }}
      whileTap={{ scale: 0.98 }}
      transition={{ duration: 0.15 }}
    >
      {/* Avatar */}
      <div className="customer-card-avatar">
        <User className="w-5 h-5" />
      </div>

      {/* Info */}
      <div className="customer-card-info">
        <h3 className="customer-card-name">{customer.name}</h3>

        {customer.contact && (
          <div className="customer-card-detail">
            <Phone className="w-3.5 h-3.5" />
            <span>{customer.contact}</span>
          </div>
        )}

        {customer.address && (
          <div className="customer-card-detail">
            <MapPin className="w-3.5 h-3.5" />
            <span>{customer.address}</span>
          </div>
        )}
      </div>

      {/* Selected Indicator */}
      {isSelected && <div className="customer-card-indicator" />}
    </motion.div>
  );
};

export default CustomerCard;
