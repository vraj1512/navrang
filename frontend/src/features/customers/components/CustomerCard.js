import React from 'react';
import { User, Phone, MapPin } from 'lucide-react';
import './CustomerCard.css';

const CustomerCard = ({ customer, isSelected, onClick }) => {
  return (
    <div
      className={`customer-card m-lift ${isSelected ? 'customer-card-selected' : ''}`}
      onClick={onClick}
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
    </div>
  );
};

export default CustomerCard;
