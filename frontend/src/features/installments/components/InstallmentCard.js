import React from 'react';
import { Calendar, DollarSign, TrendingUp, AlertCircle, Clock } from 'lucide-react';
import { Card } from '../../../components/ui/CardV2';
import ProgressRing from '../../../components/ui/ProgressRingV2';
import Badge from '../../../components/ui/BadgeV2';
import Button from '../../../components/ui/ButtonCustom';
import './InstallmentCard.css';

const InstallmentCard = ({ plan, onPay, onViewDetails, onSetReminder }) => {
  // Calculate progress
  const progress = plan.total_amount > 0
    ? (plan.paid_amount / plan.total_amount) * 100
    : 0;

  // Determine status
  const getStatus = () => {
    if (plan.status === 'completed' || plan.remaining_amount <= 0) {
      return { type: 'success', label: 'Completed', color: 'success' };
    }
    // Simple status logic
    return { type: 'default', label: 'Active', color: 'primary' };
  };

  const status = getStatus();

  // Format currency
  const formatCurrency = (amount) => {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 0,
    }).format(amount);
  };

  // Format date
  const formatDate = (dateString) => {
    if (!dateString) return 'N/A';
    return new Date(dateString).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  };

  return (
    <div className="installment-card">
      {/* Header */}
      <div className="installment-card-header">
        <div className="installment-card-title-group">
          <div className="installment-card-customer">
            {plan.customer_name || 'Unknown Customer'}
          </div>
          <div className="installment-card-id">ID: {plan.id?.slice(-6) || '...'}</div>
        </div>
        <Badge variant={status.color} size="sm">
          {status.label}
        </Badge>
      </div>

      {/* Body */}
      <div className="installment-card-body">
        {/* Progress */}
        <div className="installment-card-progress-wrapper">
          <ProgressRing
            progress={progress}
            size={100}
            strokeWidth={8}
            status={status.type}
            showPercentage={true}
          />
        </div>

        {/* Stats Grid */}
        <div className="installment-card-stats">
          <div className="stat-item">
            <div className="stat-label">
              <TrendingUp className="w-3 h-3" />
              Paid
            </div>
            <div className="stat-value paid">{formatCurrency(plan.paid_amount || 0)}</div>
          </div>
          <div className="stat-item">
            <div className="stat-label">
              <AlertCircle className="w-3 h-3" />
              Remaining
            </div>
            <div className="stat-value remaining">{formatCurrency(plan.remaining_amount)}</div>
          </div>
        </div>

        {/* Schedule Info */}
        <div className="installment-card-info">
          <div className="info-badge">
            <Calendar className="w-3 h-3" />
            <span>₹{plan.installment_amount?.toLocaleString('en-IN')}/{plan.frequency === 'monthly' ? 'mo' : 'wk'}</span>
          </div>
          <div className="info-badge">
            <Clock className="w-3 h-3" />
            <span>Started {formatDate(plan.start_date)}</span>
          </div>
        </div>
      </div>

      {/* Footer Actions */}
      <div className="installment-card-footer">
        <Button
          variant="outline"
          size="sm"
          onClick={(e) => {
            e.stopPropagation();
            onViewDetails(plan);
          }}
        >
          Details
        </Button>
        
        {plan.status !== 'completed' && plan.remaining_amount > 0 && (
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={(e) => {
                e.stopPropagation();
                onSetReminder(plan);
              }}
            >
              Remind
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={(e) => {
                e.stopPropagation();
                onPay(plan);
              }}
            >
              Pay Now
            </Button>
          </>
        )}
      </div>
    </div>
  );
};

export default InstallmentCard;
