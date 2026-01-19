import React from 'react';
import { Calendar, DollarSign, TrendingUp, AlertCircle } from 'lucide-react';
import { Card, CardHeader, CardTitle, CardContent, CardFooter } from '../../../components/ui/CardV2';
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

    // Check if overdue (simple check - can be enhanced)
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // This is simplified - you'd check against actual schedule dates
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
    <Card elevation={1} hover className="installment-card">
      <CardHeader>
        <div className="installment-card-header-content">
          <CardTitle className="installment-card-title">
            {plan.customer_name || 'Unknown Customer'}
          </CardTitle>
          <Badge variant={status.color} size="sm">
            {status.label}
          </Badge>
        </div>
      </CardHeader>

      <CardContent>
        {/* Progress Ring */}
        <div className="installment-card-progress">
          <ProgressRing
            progress={progress}
            size={120}
            strokeWidth={10}
            status={status.type}
            showPercentage={true}
          />
        </div>

        {/* Amounts */}
        <div className="installment-card-amounts">
          <div className="amount-item">
            <div className="amount-label">
              <DollarSign className="w-4 h-4" />
              <span>Total</span>
            </div>
            <div className="amount-value">{formatCurrency(plan.total_amount)}</div>
          </div>

          <div className="amount-item">
            <div className="amount-label">
              <TrendingUp className="w-4 h-4" />
              <span>Paid</span>
            </div>
            <div className="amount-value amount-paid">{formatCurrency(plan.paid_amount || 0)}</div>
          </div>

          <div className="amount-item">
            <div className="amount-label">
              <AlertCircle className="w-4 h-4" />
              <span>Remaining</span>
            </div>
            <div className="amount-value amount-remaining">{formatCurrency(plan.remaining_amount)}</div>
          </div>
        </div>

        {/* Schedule Info */}
        <div className="installment-card-info">
          <div className="info-item">
            <Calendar className="w-4 h-4" />
            <span>₹{formatCurrency(plan.installment_amount)} / {plan.frequency}</span>
          </div>
          {plan.start_date && (
            <div className="info-item">
              <span className="info-label">Started:</span>
              <span>{formatDate(plan.start_date)}</span>
            </div>
          )}
        </div>
      </CardContent>

      <CardFooter>
        <div className="installment-card-actions">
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
                Pay
              </Button>
            </>
          )}
        </div>
      </CardFooter>
    </Card>
  );
};

export default InstallmentCard;
