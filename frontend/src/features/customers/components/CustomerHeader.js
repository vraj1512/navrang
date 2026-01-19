import React, { useState } from 'react';
import { Edit, Trash2, Phone, MapPin } from 'lucide-react';
import Button from '../../../components/ui/Button';
import AddCustomerDialog from './AddCustomerDialog';
import useCustomerStore from '../store/customerStore';
import { toast } from 'react-toastify';
import './CustomerHeader.css';

const CustomerHeader = ({ customer }) => {
  const { deleteCustomer } = useCustomerStore();
  const [showEditDialog, setShowEditDialog] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const handleDelete = async () => {
    if (!window.confirm(`Are you sure you want to delete customer "${customer.name}"? This action can be reversed.`)) {
      return;
    }

    setIsDeleting(true);
    try {
      await deleteCustomer(customer.id);
      toast.success('Customer deleted successfully');
    } catch (error) {
      console.error('Delete failed:', error);
    } finally {
      setIsDeleting(false);
    }
  };

  if (!customer) return null;

  return (
    <>
      <div className="customer-header">
        <div className="customer-header-info">
          <h1 className="customer-header-name">{customer.name}</h1>
          <div className="customer-header-details">
            {customer.contact && (
              <div className="customer-header-detail">
                <Phone className="w-4 h-4" />
                <span>{customer.contact}</span>
              </div>
            )}
            {customer.address && (
              <div className="customer-header-detail">
                <MapPin className="w-4 h-4" />
                <span>{customer.address}</span>
              </div>
            )}
          </div>
        </div>

        <div className="customer-header-actions">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setShowEditDialog(true)}
          >
            <Edit className="w-4 h-4" />
            Edit
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleDelete}
            loading={isDeleting}
            disabled={isDeleting}
          >
            <Trash2 className="w-4 h-4" />
            Delete
          </Button>
        </div>
      </div>

      {/* Edit Customer Dialog */}
      <AddCustomerDialog
        open={showEditDialog}
        onOpenChange={setShowEditDialog}
        customer={customer}
      />
    </>
  );
};

export default CustomerHeader;
