import React, { useState, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  DialogFooter,
} from '../../../components/ui/DialogV2';
import Input from '../../../components/ui/InputV2';
import Button from '../../../components/ui/ButtonCustom';
import useCustomerStore from '../store/customerStore';
import './AddCustomerDialog.css';

const AddCustomerDialog = ({ open, onOpenChange, customer = null }) => {
  const { addCustomer, updateCustomer, isLoading } = useCustomerStore();

  const isEdit = !!customer;

  const [formData, setFormData] = useState({
    name: '',
    contact: '',
    address: '',
  });

  const [errors, setErrors] = useState({});

  // Populate form when editing
  useEffect(() => {
    if (customer) {
      setFormData({
        name: customer.name || '',
        contact: customer.contact || '',
        address: customer.address || '',
      });
    } else {
      setFormData({
        name: '',
        contact: '',
        address: '',
      });
    }
    setErrors({});
  }, [customer, open]);

  const handleChange = (field, value) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
    // Clear error for this field
    if (errors[field]) {
      setErrors((prev) => ({ ...prev, [field]: null }));
    }
  };

  const validate = () => {
    const newErrors = {};

    if (!formData.name || formData.name.trim().length === 0) {
      newErrors.name = 'Customer name is required';
    } else if (formData.name.trim().length < 2) {
      newErrors.name = 'Name must be at least 2 characters';
    }

    // Contact is optional but if provided, validate format
    if (formData.contact && formData.contact.trim().length > 0) {
      const phoneRegex = /^[0-9]{10}$/;
      const cleanedContact = formData.contact.replace(/\D/g, '');
      if (!phoneRegex.test(cleanedContact)) {
        newErrors.contact = 'Contact must be a valid 10-digit phone number';
      }
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!validate()) return;

    try {
      const customerData = {
        name: formData.name.trim(),
        contact: formData.contact.trim() || null,
        address: formData.address.trim() || null,
      };

      if (isEdit) {
        await updateCustomer(customer.id, customerData);
      } else {
        await addCustomer(customerData);
      }

      // Reset form
      setFormData({
        name: '',
        contact: '',
        address: '',
      });
      setErrors({});

      // Close dialog
      onOpenChange(false);
    } catch (error) {
      console.error('Customer save failed:', error);
    }
  };

  const handleClose = () => {
    setFormData({
      name: '',
      contact: '',
      address: '',
    });
    setErrors({});
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent
        title={isEdit ? 'Edit Customer' : 'Add New Customer'}
        description={isEdit ? 'Update customer information' : 'Create a new customer record'}
        size="md"
      >
        <form onSubmit={handleSubmit} className="customer-form">
          {/* Name */}
          <Input
            label="Customer Name"
            type="text"
            value={formData.name}
            onChange={(e) => handleChange('name', e.target.value)}
            error={errors.name}
            placeholder="Enter customer name"
            required
            fullWidth
            autoFocus
          />

          {/* Contact */}
          <Input
            label="Contact Number"
            type="tel"
            value={formData.contact}
            onChange={(e) => handleChange('contact', e.target.value)}
            error={errors.contact}
            placeholder="10-digit phone number"
            helperText="Optional - Format: 9876543210"
            fullWidth
          />

          {/* Address */}
          <div className="input-wrapper" style={{ width: '100%' }}>
            <label className="input-label">Address</label>
            <textarea
              value={formData.address}
              onChange={(e) => handleChange('address', e.target.value)}
              placeholder="Enter customer address..."
              className="customer-address-textarea"
              rows={3}
            />
            <span className="input-helper-text">Optional</span>
          </div>

          {/* Footer Actions */}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={handleClose}
              disabled={isLoading}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={isLoading}
              disabled={isLoading}
            >
              {isEdit ? 'Update Customer' : 'Add Customer'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default AddCustomerDialog;
