import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import { API } from "../App";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../components/ui/select";
import { Textarea } from "../components/ui/textarea";
import { Card } from "../components/ui/card";
import { toast } from "sonner";
import { Toaster } from "../components/ui/sonner";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;

const JewelleryEntry = () => {
  const navigate = useNavigate();
  const [suppliers, setSuppliers] = useState([]);
  const [voucherImage, setVoucherImage] = useState(null);
  const [voucherPreview, setVoucherPreview] = useState("");
  const [notes, setNotes] = useState("");
  const [status, setStatus] = useState("pending");
  
  const [items, setItems] = useState([{
    supplier_id: "",
    supplier_name: "",
    purity: "",
    gross_weight: "",
    net_weight: "",
    wastage_percent: "",
    fine_payable: 0,
    extra_charges: "",
    jewellery_image: null,
    jewellery_preview: ""
  }]);

  useEffect(() => {
    fetchSuppliers();
  }, []);

  const fetchSuppliers = async () => {
    try {
      const response = await axios.get(`${API}/suppliers`);
      setSuppliers(response.data);
    } catch (error) {
      console.error("Error fetching suppliers:", error);
      toast.error("Failed to load suppliers");
    }
  };

  const calculateFinePayable = (net_weight, purity, wastage) => {
    if (!net_weight || !purity) return 0;
    const wastageVal = wastage || 0;
    return (parseFloat(net_weight) * (parseFloat(purity) + parseFloat(wastageVal)) / 100).toFixed(3);
  };

  const handleItemChange = (index, field, value) => {
    const updatedItems = [...items];
    updatedItems[index][field] = value;

    // Auto-copy gross to net weight
    if (field === "gross_weight" && !updatedItems[index].net_weight) {
      updatedItems[index].net_weight = value;
    }

    // Find supplier name
    if (field === "supplier_id") {
      const supplier = suppliers.find(s => s.id === value);
      updatedItems[index].supplier_name = supplier ? supplier.name : "";
    }

    // Calculate fine payable
    if (field === "net_weight" || field === "purity" || field === "wastage_percent") {
      updatedItems[index].fine_payable = calculateFinePayable(
        updatedItems[index].net_weight,
        updatedItems[index].purity,
        updatedItems[index].wastage_percent
      );
    }

    setItems(updatedItems);
  };

  const handleImageUpload = async (index, file, type) => {
    if (!file) return;

    const formData = new FormData();
    formData.append("file", file);

    try {
      const response = await axios.post(`${API}/upload`, formData, {
        headers: { "Content-Type": "multipart/form-data" }
      });

      const imageUrl = `${BACKEND_URL}${response.data.url}`;

      if (type === "voucher") {
        setVoucherImage(response.data.filename);
        setVoucherPreview(imageUrl);
      } else {
        const updatedItems = [...items];
        updatedItems[index].jewellery_image = response.data.filename;
        updatedItems[index].jewellery_preview = imageUrl;
        setItems(updatedItems);
      }

      toast.success("Image uploaded successfully");
    } catch (error) {
      console.error("Error uploading image:", error);
      toast.error("Failed to upload image");
    }
  };

  const addItem = () => {
    setItems([...items, {
      supplier_id: "",
      supplier_name: "",
      purity: "",
      gross_weight: "",
      net_weight: "",
      wastage_percent: "",
      fine_payable: 0,
      extra_charges: "",
      jewellery_image: null,
      jewellery_preview: ""
    }]);
  };

  const removeItem = (index) => {
    if (items.length === 1) {
      toast.error("At least one item is required");
      return;
    }
    const updatedItems = items.filter((_, i) => i !== index);
    setItems(updatedItems);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    // Validation
    if (!voucherImage) {
      toast.error("Voucher image is mandatory");
      return;
    }

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (!item.supplier_id || !item.purity || !item.gross_weight || !item.net_weight) {
        toast.error(`Item ${i + 1}: Please fill all required fields`);
        return;
      }
    }

    try {
      const entryData = {
        items: items.map(item => ({
          supplier_id: item.supplier_id,
          supplier_name: item.supplier_name,
          purity: parseFloat(item.purity),
          gross_weight: parseFloat(item.gross_weight),
          net_weight: parseFloat(item.net_weight),
          wastage_percent: parseFloat(item.wastage_percent) || 0,
          fine_payable: parseFloat(item.fine_payable),
          extra_charges: parseFloat(item.extra_charges) || 0,
          jewellery_image: item.jewellery_image
        })),
        voucher_image: voucherImage,
        notes: notes,
        status: status
      };

      await axios.post(`${API}/jewellery-entries`, entryData);
      toast.success("Jewellery entry created successfully");
      
      // Reset form
      setItems([{
        supplier_id: "",
        supplier_name: "",
        purity: "",
        gross_weight: "",
        net_weight: "",
        wastage_percent: "",
        fine_payable: 0,
        extra_charges: "",
        jewellery_image: null,
        jewellery_preview: ""
      }]);
      setVoucherImage(null);
      setVoucherPreview("");
      setNotes("");
      setStatus("pending");

      // Navigate to ledger
      setTimeout(() => navigate("/ledger"), 1500);
    } catch (error) {
      console.error("Error creating entry:", error);
      toast.error("Failed to create entry");
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-amber-50 via-orange-50 to-yellow-50">
      <Toaster position="top-right" />
      
      {/* Header */}
      <div className="bg-gradient-to-r from-amber-800 to-orange-900 text-white py-6 shadow-lg">
        <div className="container mx-auto px-4">
          <button
            onClick={() => navigate("/")}
            className="back-button mb-4"
            data-testid="back-to-dashboard-btn"
          >
            ← Back to Dashboard
          </button>
          <h1 className="text-4xl font-bold" style={{ fontFamily: "'Playfair Display', serif" }}>
            Jewellery Entry
          </h1>
          <p className="text-amber-100 mt-2">Log received jewellery from suppliers</p>
        </div>
      </div>

      <div className="container mx-auto px-4 py-8">
        <form onSubmit={handleSubmit}>
          {/* Voucher Image (Stays same for all items) */}
          <Card className="bg-white p-8 rounded-2xl shadow-xl border-2 border-amber-200 mb-8">
            <h2 className="text-2xl font-bold text-amber-900 mb-6" style={{ fontFamily: "'Playfair Display', serif" }}>
              Voucher Image (Mandatory) *
            </h2>
            
            <div className="space-y-4">
              <Input
                type="file"
                accept="image/*"
                onChange={(e) => handleImageUpload(0, e.target.files[0], "voucher")}
                className="input-field"
                data-testid="voucher-image-input"
              />
              
              {voucherPreview && (
                <img
                  src={voucherPreview}
                  alt="Voucher"
                  className="image-preview"
                  data-testid="voucher-preview"
                />
              )}
            </div>
          </Card>

          {/* Jewellery Items */}
          {items.map((item, index) => (
            <Card key={index} className="bg-white p-8 rounded-2xl shadow-xl border-2 border-amber-200 mb-8 fade-in">
              <div className="flex justify-between items-center mb-6">
                <h2 className="text-2xl font-bold text-amber-900" style={{ fontFamily: "'Playfair Display', serif" }}>
                  Jewellery Item #{index + 1}
                </h2>
                {items.length > 1 && (
                  <button
                    type="button"
                    onClick={() => removeItem(index)}
                    className="text-red-600 hover:text-red-800 font-bold text-xl px-4 py-2"
                    data-testid={`remove-item-${index}`}
                  >
                    🗑️ Remove
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Supplier */}
                <div>
                  <Label className="label-text">Supplier Name *</Label>
                  <select
                    value={item.supplier_id}
                    onChange={(e) => handleItemChange(index, "supplier_id", e.target.value)}
                    className="input-field"
                    data-testid={`supplier-select-${index}`}
                    required
                  >
                    <option value="">Select Supplier</option>
                    {suppliers.map(supplier => (
                      <option key={supplier.id} value={supplier.id}>
                        {supplier.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Purity */}
                <div>
                  <Label className="label-text">Purity *</Label>
                  <select
                    value={item.purity}
                    onChange={(e) => handleItemChange(index, "purity", e.target.value)}
                    className="input-field"
                    data-testid={`purity-select-${index}`}
                    required
                  >
                    <option value="">Select Purity</option>
                    <option value="92">92</option>
                    <option value="84">84</option>
                    <option value="76">76</option>
                    <option value="70">70</option>
                  </select>
                </div>

                {/* Gross Weight */}
                <div>
                  <Label className="label-text">Gross Weight (grams) *</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={item.gross_weight}
                    onChange={(e) => handleItemChange(index, "gross_weight", e.target.value)}
                    className="input-field"
                    placeholder="0.00"
                    data-testid={`gross-weight-${index}`}
                    required
                  />
                </div>

                {/* Net Weight */}
                <div>
                  <Label className="label-text">Net Weight (grams) *</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={item.net_weight}
                    onChange={(e) => handleItemChange(index, "net_weight", e.target.value)}
                    className="input-field"
                    placeholder="0.00"
                    data-testid={`net-weight-${index}`}
                    required
                  />
                </div>

                {/* Wastage % */}
                <div>
                  <Label className="label-text">Wastage %</Label>
                  <Input
                    type="number"
                    step="0.1"
                    value={item.wastage_percent}
                    onChange={(e) => handleItemChange(index, "wastage_percent", e.target.value)}
                    className="input-field"
                    placeholder="0.0"
                    data-testid={`wastage-${index}`}
                  />
                </div>

                {/* Fine Payable (Auto-calculated) */}
                <div>
                  <Label className="label-text">Fine Payable (999 eqv) *</Label>
                  <Input
                    type="text"
                    value={`${item.fine_payable} grams`}
                    readOnly
                    className="input-field bg-amber-50 font-bold text-amber-900"
                    data-testid={`fine-payable-${index}`}
                  />
                  <p className="text-sm text-amber-600 mt-1">
                    Formula: Net Weight × (Purity + Wastage) ÷ 100
                  </p>
                </div>

                {/* Extra Charges */}
                <div>
                  <Label className="label-text">Extra Charges ₹ (Optional)</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={item.extra_charges}
                    onChange={(e) => handleItemChange(index, "extra_charges", e.target.value)}
                    className="input-field"
                    placeholder="0.00"
                    data-testid={`extra-charges-${index}`}
                  />
                  <p className="text-sm text-amber-600 mt-1">
                    e.g., Rhodium, Moti, Oxidize
                  </p>
                </div>

                {/* Jewellery Image */}
                <div className="md:col-span-2">
                  <Label className="label-text">Jewellery Image (Optional)</Label>
                  <Input
                    type="file"
                    accept="image/*"
                    onChange={(e) => handleImageUpload(index, e.target.files[0], "jewellery")}
                    className="input-field"
                    data-testid={`jewellery-image-${index}`}
                  />
                  
                  {item.jewellery_preview && (
                    <img
                      src={item.jewellery_preview}
                      alt="Jewellery"
                      className="image-preview mt-4"
                      data-testid={`jewellery-preview-${index}`}
                    />
                  )}
                </div>
              </div>
            </Card>
          ))}

          {/* Add More Items Button */}
          <div className="mb-8">
            <button
              type="button"
              onClick={addItem}
              className="btn-secondary text-xl py-4 px-8"
              data-testid="add-item-btn"
            >
              + Add Another Jewellery Item
            </button>
          </div>

          {/* Notes and Status */}
          <Card className="bg-white p-8 rounded-2xl shadow-xl border-2 border-amber-200 mb-8">
            <div className="space-y-6">
              <div>
                <Label className="label-text">Notes (Optional)</Label>
                <Textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="input-field min-h-[100px]"
                  placeholder="Any additional notes..."
                  data-testid="notes-input"
                />
              </div>

              <div>
                <Label className="label-text">Status</Label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                  className="input-field"
                  data-testid="status-select"
                >
                  <option value="pending">Pending</option>
                  <option value="settled">Settled</option>
                  <option value="dispute">Dispute</option>
                </select>
              </div>
            </div>
          </Card>

          {/* Submit Button */}
          <div className="flex justify-center">
            <Button
              type="submit"
              className="btn-primary text-2xl py-6 px-12"
              data-testid="submit-entry-btn"
            >
              💾 Save Entry
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default JewelleryEntry;