/**
 * Customer Details Component
 * Shows selected customer info with modern tabs for Installments and Debits
 */
import React from 'react';
import { User, Phone, MapPin, Wallet, CreditCard, FileText, Plus } from 'lucide-react';
import { Card } from '../ui/card';
import { Button } from '../ui/button';

const CustomerDetails = ({
  customer,
  customerBalance,
  activeTab,
  installmentCount,
  debitCount,
  onTabChange,
  onAddInstallment,
  onAddDebit,
}) => {
  if (!customer) return null;

  return (
    <Card className="overflow-hidden border-2 border-border shadow-xl">
      {/* Header with Gradient */}
      <div className="bg-primary p-6">
        <div className="flex flex-col lg:flex-row justify-between items-start gap-6">
          {/* Customer Info */}
          <div className="flex-1">
            <div className="flex items-start gap-4">
              {/* Avatar */}
              <div className="flex-shrink-0">
                <div className="w-16 h-16 rounded-2xl bg-white/15 flex items-center justify-center border-2 border-white/30 shadow-lg">
                  <User className="h-8 w-8 text-white" />
                </div>
              </div>

              {/* Info */}
              <div className="flex-1">
                <h3 className="text-2xl font-bold text-white mb-2">{customer.name}</h3>

                {customer.contact && (
                  <div className="flex items-center gap-2 text-blue-50 mb-1.5">
                    <Phone className="h-4 w-4" />
                    <span className="font-medium">{customer.contact}</span>
                  </div>
                )}

                {customer.address && (
                  <div className="flex items-center gap-2 text-blue-50">
                    <MapPin className="h-4 w-4" />
                    <span className="text-sm">{customer.address}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Account Balance */}
            {customerBalance && (
              <div className="mt-4 p-4 bg-white/10 backdrop-blur-sm rounded-xl border border-white/20">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Wallet className="h-5 w-5 text-white/80" />
                    <p className="text-sm font-medium text-white/90">Account Balance</p>
                  </div>
                  <p className="text-2xl font-bold text-white">
                    ₹{customerBalance.balance?.toLocaleString('en-IN') || 0}
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Tab Navigation */}
          <div className="flex flex-col gap-3 w-full lg:w-auto">
            {/* Tabs */}
            <div className="bg-white/10 backdrop-blur-sm rounded-xl p-1.5 border border-white/20 shadow-lg">
              <button
                onClick={() => onTabChange('installments')}
                className={`flex items-center gap-2 px-4 py-3 text-sm font-semibold rounded-lg transition-colors duration-300 w-full lg:w-auto ${
                  activeTab === 'installments'
                    ? 'bg-white text-[#5C4A3F] dark:text-[#CBBBA9] shadow-lg'
                    : 'text-white hover:bg-white/10'
                }`}
              >
                <CreditCard className="h-4 w-4" />
                Installments
                <span className={`ml-auto px-2 py-0.5 rounded-full text-xs font-bold ${
                  activeTab === 'installments'
                    ? 'bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9]'
                    : 'bg-white/20 text-white'
                }`}>
                  {installmentCount}
                </span>
              </button>

              <button
                onClick={() => onTabChange('debits')}
                className={`flex items-center gap-2 px-4 py-3 text-sm font-semibold rounded-lg transition-colors duration-300 mt-1.5 w-full lg:w-auto ${
                  activeTab === 'debits'
                    ? 'bg-white text-[#5C4A3F] dark:text-[#CBBBA9] shadow-lg'
                    : 'text-white hover:bg-white/10'
                }`}
              >
                <FileText className="h-4 w-4" />
                Pending Bills
                <span className={`ml-auto px-2 py-0.5 rounded-full text-xs font-bold ${
                  activeTab === 'debits'
                    ? 'bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9]'
                    : 'bg-white/20 text-white'
                }`}>
                  {debitCount}
                </span>
              </button>
            </div>

            {/* Action Buttons */}
            <div className="flex flex-col gap-2">
              <Button
                onClick={(e) => {
                  // 🛡️ CRITICAL FIX V1: Prevent event propagation that could cause instant modal close
                  e.preventDefault();
                  e.stopPropagation();
                  if (e.nativeEvent) e.nativeEvent.stopImmediatePropagation();
                  onAddInstallment();
                }}
                type="button"
                className="bg-white hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9] font-semibold shadow-lg hover:shadow-xl transition-colors duration-300 group"
              >
                <Plus className="h-5 w-5 mr-2 group-hover:rotate-90 transition-transform" />
                New Installment
              </Button>
              <Button
                onClick={(e) => {
                  // 🛡️ CRITICAL FIX V1: Prevent event propagation that could cause instant modal close
                  e.preventDefault();
                  e.stopPropagation();
                  if (e.nativeEvent) e.nativeEvent.stopImmediatePropagation();
                  onAddDebit();
                }}
                type="button"
                className="bg-white/90 hover:bg-white text-[#5C4A3F] dark:text-[#CBBBA9] font-semibold shadow-lg hover:shadow-xl transition-colors duration-300 group"
              >
                <Plus className="h-5 w-5 mr-2 group-hover:rotate-90 transition-transform" />
                Add Pending Bill
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* Active Tab Indicator */}
      <div className="h-1.5 bg-background"
        style={{
          color: activeTab === 'installments' ? '#3b82f6' : '#a855f7'
        }}
      ></div>
    </Card>
  );
};

export default CustomerDetails;
