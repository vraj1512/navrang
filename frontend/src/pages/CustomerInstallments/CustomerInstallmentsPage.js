import React, { useState, useEffect } from 'react';
import { Plus } from 'lucide-react';
import CustomerSidebar from '../../features/customers/components/CustomerSidebar';
import CustomerHeader from '../../features/customers/components/CustomerHeader';
import AddCustomerDialog from '../../features/customers/components/AddCustomerDialog';
import InstallmentGrid from '../../features/installments/components/InstallmentGrid';
import AddPlanDialog from '../../features/installments/components/AddPlanDialog';
import RecordPaymentDialog from '../../features/installments/components/RecordPaymentDialog';
import PlanDetailsDialog from '../../features/installments/components/PlanDetailsDialog';
import ReminderDialog from '../../features/reminders/components/ReminderDialog';
import VoucherDialog from '../../features/vouchers/components/VoucherDialog';
import Button from '../../components/ui/ButtonCustom';
import useCustomerStore from '../../features/customers/store/customerStore';
import useInstallmentStore from '../../features/installments/store/installmentStore';
import './CustomerInstallmentsPage.css';

const CustomerInstallmentsPage = () => {
  const { selectedCustomer } = useCustomerStore();
  const { plans, fetchPlans, updateReminder, isLoading } = useInstallmentStore();

  // Dialog states
  const [showAddCustomerDialog, setShowAddCustomerDialog] = useState(false);
  const [showAddPlanDialog, setShowAddPlanDialog] = useState(false);
  const [showPaymentDialog, setShowPaymentDialog] = useState(false);
  const [showPlanDetailsDialog, setShowPlanDetailsDialog] = useState(false);
  const [showReminderDialog, setShowReminderDialog] = useState(false);
  const [showVoucherDialog, setShowVoucherDialog] = useState(false);

  // Selected items
  const [selectedPlan, setSelectedPlan] = useState(null);
  const [reminderItem, setReminderItem] = useState(null);

  // Fetch plans when customer changes
  useEffect(() => {
    if (selectedCustomer) {
      fetchPlans(selectedCustomer.id);
    }
  }, [selectedCustomer, fetchPlans]);

  const handlePay = (plan) => {
    setSelectedPlan(plan);
    setShowPaymentDialog(true);
  };

  const handlePaymentSuccess = (shouldShowVoucher) => {
    if (shouldShowVoucher) {
      // Small delay to allow dialog to close smoothly
      setTimeout(() => {
        setShowVoucherDialog(true);
      }, 200);
    }

    // Refresh plans after payment
    if (selectedCustomer) {
      fetchPlans(selectedCustomer.id);
    }
  };

  const handleViewDetails = (plan) => {
    setSelectedPlan(plan);
    setShowPlanDetailsDialog(true);
  };

  const handleSetReminder = (plan) => {
    setReminderItem(plan);
    setShowReminderDialog(true);
  };

  const handleSaveReminder = async (planId, followUpDate, notes) => {
    await updateReminder(planId, followUpDate);
    // Optionally save notes somewhere if backend supports it
  };

  const handleAddCustomer = () => {
    setShowAddCustomerDialog(true);
  };

  const handleAddPlan = () => {
    setShowAddPlanDialog(true);
  };

  return (
    <div className="customer-installments-page">
      {/* Sidebar */}
      <CustomerSidebar onAddCustomer={handleAddCustomer} />

      {/* Main Content */}
      <div className="main-content">
        {!selectedCustomer ? (
          <div className="empty-state">
            <div className="empty-state-icon">👤</div>
            <h2 className="empty-state-title">No Customer Selected</h2>
            <p className="empty-state-description">
              Select a customer from the sidebar to view their installment plans
            </p>
          </div>
        ) : (
          <div className="content-container">
            {/* Customer Header with Edit/Delete */}
            <CustomerHeader customer={selectedCustomer} />

            {/* Actions Bar */}
            <div className="content-actions" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px' }}>
              <div>
                <h3 style={{ fontSize: '1.1rem', fontWeight: '600', color: '#374151', margin: 0 }}>
                  Installment Plans
                </h3>
              </div>
              <Button
                variant="primary"
                onClick={handleAddPlan}
              >
                <Plus className="w-4 h-4" />
                Add New Plan
              </Button>
            </div>

            {/* Installment Plans Grid */}
            <InstallmentGrid
              plans={plans}
              isLoading={isLoading}
              onPay={handlePay}
              onViewDetails={handleViewDetails}
              onSetReminder={handleSetReminder}
              onAddPlan={handleAddPlan}
            />
          </div>
        )}
      </div>

      {/* Dialogs */}
      <AddCustomerDialog
        open={showAddCustomerDialog}
        onOpenChange={setShowAddCustomerDialog}
      />

      <AddPlanDialog
        open={showAddPlanDialog}
        onOpenChange={setShowAddPlanDialog}
        customer={selectedCustomer}
      />

      <RecordPaymentDialog
        open={showPaymentDialog}
        onOpenChange={setShowPaymentDialog}
        plan={selectedPlan}
        onSuccess={handlePaymentSuccess}
      />

      <PlanDetailsDialog
        open={showPlanDetailsDialog}
        onOpenChange={setShowPlanDetailsDialog}
        plan={selectedPlan}
        onPay={handlePay}
        onSetReminder={handleSetReminder}
      />

      <ReminderDialog
        open={showReminderDialog}
        onOpenChange={setShowReminderDialog}
        item={reminderItem}
        onSave={handleSaveReminder}
        isLoading={isLoading}
      />

      <VoucherDialog
        open={showVoucherDialog}
        onOpenChange={setShowVoucherDialog}
      />
    </div>
  );
};

export default CustomerInstallmentsPage;
