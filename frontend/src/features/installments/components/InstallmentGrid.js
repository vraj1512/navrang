import React from 'react';
import InstallmentCard from './InstallmentCard';
import { Plus } from 'lucide-react';
import Button from '../../../components/ui/ButtonCustom';
import './InstallmentGrid.css';

const InstallmentGrid = ({
  plans,
  isLoading,
  onPay,
  onViewDetails,
  onSetReminder,
  onAddPlan
}) => {
  if (isLoading) {
    return (
      <div className="installment-grid-loading">
        {[1, 2, 3].map((i) => (
          <div key={i} className="installment-card-skeleton" />
        ))}
      </div>
    );
  }

  if (!plans || plans.length === 0) {
    return (
      <div className="installment-grid-empty">
        <div className="empty-state-icon">📊</div>
        <h3 className="empty-state-title">No Installment Plans</h3>
        <p className="empty-state-description">
          This customer doesn't have any installment plans yet
        </p>
        <Button variant="primary" onClick={onAddPlan}>
          <Plus className="w-4 h-4" />
          Create First Plan
        </Button>
      </div>
    );
  }

  return (
    <div className="installment-grid m-stagger">
      {plans.map((plan) => (
        <InstallmentCard
          key={plan.id}
          plan={plan}
          onPay={onPay}
          onViewDetails={onViewDetails}
          onSetReminder={onSetReminder}
        />
      ))}
    </div>
  );
};

export default InstallmentGrid;
