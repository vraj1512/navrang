/**
 * Debit Management Component
 * Manages pending bills and receivables with modern UI
 */
import React from 'react';
import { FileText, Plus } from 'lucide-react';
import { Card } from '../ui/card';
import { Button } from '../ui/button';
import DebitProgressCard from '../installments/DebitProgressCard';
import { isOverdue, isToday } from '../../utils/notificationScheduler';

const DebitManagement = ({
  customerDebits,
  onRecordPayment,
  onSetFollowUp,
  onDeleteDebit,
  onAddDebit,
}) => {
  return (
    <div className="space-y-6">
      {/* Header Card */}
      <Card className="overflow-hidden border-2 border-purple-100 dark:border-purple-900/30 shadow-lg">
        <div className="bg-gradient-to-r from-purple-600 via-violet-600 to-purple-700 p-6">
          <div className="flex items-center gap-3">
            <div className="bg-white/20 backdrop-blur-sm p-3 rounded-xl">
              <FileText className="h-6 w-6 text-white" />
            </div>
            <div>
              <h4 className="text-2xl font-bold text-white mb-1">Pending Bills & Receivables</h4>
              <p className="text-purple-50">
                Track jewelry sales with partial payments - know who owes money and when to collect
              </p>
              <p className="text-lg font-semibold text-white mt-2">
                {customerDebits?.length || 0} {(customerDebits?.length || 0) === 1 ? 'bill' : 'bills'} pending
              </p>
            </div>
          </div>
        </div>
      </Card>

      {/* Empty State */}
      {!customerDebits || customerDebits.length === 0 ? (
        <Card className="p-12 text-center border-2 border-dashed border-purple-300 dark:border-purple-700 bg-gradient-to-br from-purple-50/50 to-violet-50/50 dark:from-purple-900/10 dark:to-violet-900/10 shadow-lg">
          <div className="inline-flex items-center justify-center w-24 h-24 rounded-full bg-purple-100 dark:bg-purple-900/30 mb-6">
            <FileText className="h-12 w-12 text-purple-600 dark:text-purple-400" />
          </div>
          <h3 className="text-2xl font-bold text-gray-900 dark:text-gray-100 mb-3">
            No Pending Bills Found
          </h3>
          <p className="text-gray-600 dark:text-gray-400 mb-2 text-lg max-w-md mx-auto">
            Track partial payments and receivables
          </p>
          <p className="text-sm text-gray-500 dark:text-gray-400 mb-8 max-w-lg mx-auto">
            <span className="font-semibold">Example:</span> Customer bought jewelry worth ₹2,00,000,
            paid ₹1,90,000 today, owes ₹10,000 - track the remaining balance here
          </p>
          <Button
            onClick={(e) => {
              // 🛡️ CRITICAL FIX V1: Prevent event propagation that could cause instant modal close
              e.preventDefault();
              e.stopPropagation();
              if (e.nativeEvent) e.nativeEvent.stopImmediatePropagation();
              onAddDebit();
            }}
            type="button"
            className="bg-gradient-to-r from-purple-600 to-violet-600 hover:from-purple-700 hover:to-violet-700 text-white px-8 py-4 text-lg font-semibold shadow-xl hover:shadow-2xl transition-all duration-300"
          >
            <Plus className="h-5 w-5 mr-2" />
            Add First Pending Bill
          </Button>
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-6">
          {customerDebits.map((debit) => (
            <DebitProgressCard
              key={debit.id || debit._id}
              debit={debit}
              onRecordPayment={(d) => onRecordPayment(d)}
              onSetReminder={(d) => onSetFollowUp('debit', d)}
              onDelete={(d) => onDeleteDebit(d.id || d._id)}
              isOverdue={isOverdue(debit.follow_up_date || debit.due_date)}
              isDueToday={isToday(debit.follow_up_date || debit.due_date)}
            />
          ))}
        </div>
      )}
    </div>
  );
};

export default DebitManagement;
