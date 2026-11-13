/**
 * Bulk Entry Helper Component
 * Quick entry for multiple jewellery items with combined weights
 */
import React, { useState, useEffect } from 'react';
import { Plus, Trash2, Copy, Calculator, Check } from 'lucide-react';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Card } from './ui/card';
import { toast } from 'sonner';

// Pre-defined common jewellery items
const COMMON_ITEMS = [
  { name: 'Pendent Set', defaultPcsPerItem: 3, icon: '💎' },
  { name: 'Gents Ring', defaultPcsPerItem: 1, icon: '💍' },
  { name: 'Ladies Ring', defaultPcsPerItem: 1, icon: '💍' },
  { name: 'Ladies Bracelet', defaultPcsPerItem: 1, icon: '📿' },
  { name: 'MS Dokiyu', defaultPcsPerItem: 1, icon: '⭕' },
  { name: 'Tops', defaultPcsPerItem: 2, icon: '👂' },
  { name: 'Necklace', defaultPcsPerItem: 1, icon: '📿' },
  { name: 'Bangles Set', defaultPcsPerItem: 6, icon: '⚪' },
  { name: 'Earrings Pair', defaultPcsPerItem: 2, icon: '👂' },
  { name: 'Chain', defaultPcsPerItem: 1, icon: '🔗' },
];

const BulkEntryHelper = ({ onGenerate, initialData = null }) => {
  // Selected items with quantities
  const [selectedItems, setSelectedItems] = useState([]);
  const [customItem, setCustomItem] = useState({ name: '', quantity: '', pcsPerItem: '' });

  // Combined weights and details
  const [bulkData, setBulkData] = useState({
    grossWeight: '',
    lessWeight: '',
    netWeight: '',
    purity: '92',
    wastagePercent: '4',
    finePayable: '0',
    extraCharges: ''
  });

  // Calculate net weight automatically
  useEffect(() => {
    const gw = parseFloat(bulkData.grossWeight) || 0;
    const lw = parseFloat(bulkData.lessWeight) || 0;
    const nw = gw - lw;
    setBulkData(prev => ({ ...prev, netWeight: nw.toFixed(3) }));
  }, [bulkData.grossWeight, bulkData.lessWeight]);

  // Calculate fine payable
  useEffect(() => {
    const nw = parseFloat(bulkData.netWeight) || 0;
    let purity = parseFloat(bulkData.purity) || 0;
    const wastage = parseFloat(bulkData.wastagePercent) || 0;

    if (nw > 0 && purity > 0) {
      // CORRECT FORMULA: Fine Payable = (Net Weight × (Purity + Wastage)%)
      // For 999 purity (pure gold), fine payable = net weight (no wastage)
      if (purity >= 99.9) {
        // Pure gold (999) - fine payable is just the net weight
        setBulkData(prev => ({ ...prev, finePayable: nw.toFixed(3) }));
      } else {
        // Formula: (Net Weight × (Purity% + Wastage%)) / 100
        // Example: Net=10, Purity=92, Wastage=4 → 10 × (92+4)% = 10 × 96% = 9.6g
        const fine = (nw * (purity + wastage)) / 100;
        setBulkData(prev => ({ ...prev, finePayable: fine.toFixed(3) }));
      }
    }
  }, [bulkData.netWeight, bulkData.purity, bulkData.wastagePercent]);

  // Toggle item selection
  const toggleItem = (item) => {
    const exists = selectedItems.find(i => i.name === item.name);
    if (exists) {
      setSelectedItems(selectedItems.filter(i => i.name !== item.name));
    } else {
      setSelectedItems([...selectedItems, {
        name: item.name,
        icon: item.icon,
        quantity: 1,
        pcsPerItem: item.defaultPcsPerItem
      }]);
    }
  };

  // Update item quantity
  const updateItemQuantity = (itemName, field, value) => {
    setSelectedItems(selectedItems.map(item =>
      item.name === itemName ? { ...item, [field]: value } : item
    ));
  };

  // Add custom item
  const addCustomItem = () => {
    if (!customItem.name || !customItem.quantity || !customItem.pcsPerItem) {
      toast.error('Please fill all custom item fields');
      return;
    }

    setSelectedItems([...selectedItems, {
      name: customItem.name,
      icon: '✨',
      quantity: parseInt(customItem.quantity),
      pcsPerItem: parseInt(customItem.pcsPerItem)
    }]);

    setCustomItem({ name: '', quantity: '', pcsPerItem: '' });
    toast.success('Custom item added!');
  };

  // Calculate total pieces
  const calculateTotalPieces = () => {
    return selectedItems.reduce((total, item) => {
      return total + (parseInt(item.quantity) || 0) * (parseInt(item.pcsPerItem) || 0);
    }, 0);
  };

  // Generate description
  const generateDescription = () => {
    if (selectedItems.length === 0) return '';

    const parts = selectedItems.map(item => {
      const qty = parseInt(item.quantity) || 0;
      const pcs = parseInt(item.pcsPerItem) || 0;
      const totalPcs = qty * pcs;

      if (pcs > 1) {
        return `${qty} ${item.name} (${totalPcs} pcs)`;
      } else {
        return `${qty} ${item.name}`;
      }
    });

    const totalPcs = calculateTotalPieces();
    return `${parts.join(' + ')} = Total ${totalPcs} pieces`;
  };

  // Copy description
  const copyDescription = () => {
    const desc = generateDescription();
    navigator.clipboard.writeText(desc);
    toast.success('Description copied!');
  };

  // Generate final data for submission
  const handleGenerate = () => {
    if (selectedItems.length === 0) {
      toast.error('Please select at least one item');
      return;
    }

    if (!bulkData.grossWeight || !bulkData.netWeight) {
      toast.error('Please enter weights');
      return;
    }

    const data = {
      description: generateDescription(),
      totalPieces: calculateTotalPieces(),
      items: selectedItems,
      ...bulkData
    };

    onGenerate(data);
  };

  const totalPcs = calculateTotalPieces();

  return (
    <div className="space-y-6">
      {/* Quick Item Builder */}
      <Card className="p-6 border-2 border-[hsl(var(--success)/0.3)] dark:border-[hsl(var(--success)/0.3)] bg-[hsl(var(--success)/0.08)]">
        <div className="flex items-center gap-3 mb-4">
          <div className="bg-[hsl(var(--success))] p-2 rounded-lg">
            <Calculator className="h-5 w-5 text-white" />
          </div>
          <div>
            <h3 className="text-lg font-bold text-stone-900 dark:text-stone-100">Quick Item Builder</h3>
            <p className="text-sm text-stone-600 dark:text-stone-400">Select items and enter quantities</p>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3 mb-4">
          {COMMON_ITEMS.map(item => {
            const isSelected = selectedItems.find(i => i.name === item.name);
            return (
              <button
                key={item.name}
                onClick={() => toggleItem(item)}
                className={`p-3 rounded-lg border-2 transition-colors text-left ${
                  isSelected
                    ? 'bg-[hsl(var(--success)/0.08)] dark:bg-[hsl(var(--success)/0.1)] border-[hsl(var(--success)/0.3)] dark:border-[hsl(var(--success)/0.3)] shadow-md'
                    : 'bg-white dark:bg-stone-800 border-stone-200 dark:border-stone-700 hover:border-[hsl(var(--success)/0.3)] dark:hover:border-[hsl(var(--success)/0.3)]'
                }`}
              >
                <div className="text-2xl mb-1">{item.icon}</div>
                <div className="text-xs font-semibold text-stone-900 dark:text-stone-100">{item.name}</div>
                <div className="text-xs text-stone-500 dark:text-stone-400">({item.defaultPcsPerItem} pcs)</div>
              </button>
            );
          })}
        </div>

        {/* Custom Item */}
        <div className="bg-white dark:bg-stone-800 rounded-lg p-4 border-2 border-dashed border-stone-300 dark:border-stone-600">
          <p className="text-sm font-semibold text-stone-700 dark:text-stone-300 mb-3">Add Custom Item</p>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <Input
              placeholder="Item name"
              value={customItem.name}
              onChange={(e) => setCustomItem(prev => ({ ...prev, name: e.target.value }))}
              className="md:col-span-2 dark:bg-stone-700 dark:text-white dark:border-stone-500"
            />
            <Input
              type="number"
              placeholder="Quantity"
              value={customItem.quantity}
              onChange={(e) => setCustomItem(prev => ({ ...prev, quantity: e.target.value }))}
              className="dark:bg-stone-700 dark:text-white dark:border-stone-500"
            />
            <Input
              type="number"
              placeholder="Pcs/Item"
              value={customItem.pcsPerItem}
              onChange={(e) => setCustomItem(prev => ({ ...prev, pcsPerItem: e.target.value }))}
              className="dark:bg-stone-700 dark:text-white dark:border-stone-500"
            />
          </div>
          <Button
            onClick={addCustomItem}
            className="mt-3 bg-[hsl(var(--success))] hover:bg-[hsl(var(--success))] text-white w-full md:w-auto"
          >
            <Plus className="h-4 w-4 mr-2" />
            Add Custom Item
          </Button>
        </div>
      </Card>

      {/* Selected Items Details */}
      {selectedItems.length > 0 && (
        <Card className="p-6 border-2 border-border">
          <h3 className="text-lg font-bold text-stone-900 dark:text-stone-100 mb-4">Selected Items ({selectedItems.length})</h3>
          <div className="space-y-3">
            {selectedItems.map((item, index) => (
              <div key={index} className="flex items-center gap-3 bg-stone-50 dark:bg-stone-800 p-3 rounded-lg">
                <span className="text-2xl">{item.icon}</span>
                <div className="flex-1">
                  <p className="font-semibold text-stone-900 dark:text-stone-100">{item.name}</p>
                  <div className="flex gap-3 mt-1">
                    <div>
                      <Label className="text-xs dark:text-stone-400">Quantity</Label>
                      <Input
                        type="number"
                        value={item.quantity}
                        onChange={(e) => updateItemQuantity(item.name, 'quantity', e.target.value)}
                        className="h-8 w-20 dark:bg-stone-700 dark:text-white dark:border-stone-500"
                      />
                    </div>
                    <div>
                      <Label className="text-xs dark:text-stone-400">Pcs/Item</Label>
                      <Input
                        type="number"
                        value={item.pcsPerItem}
                        onChange={(e) => updateItemQuantity(item.name, 'pcsPerItem', e.target.value)}
                        className="h-8 w-20 dark:bg-stone-700 dark:text-white dark:border-stone-500"
                      />
                    </div>
                    <div className="flex items-end">
                      <div className="text-sm font-bold text-[hsl(var(--success))]">
                        = {item.quantity * item.pcsPerItem} pcs
                      </div>
                    </div>
                  </div>
                </div>
                <Button
                  onClick={() => setSelectedItems(selectedItems.filter(i => i.name !== item.name))}
                  variant="outline"
                  className="text-destructive hover:bg-[hsl(var(--destructive)/0.08)] dark:hover:bg-[hsl(var(--destructive)/0.1)]"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
          </div>

          {/* Total Pieces */}
          <div className="mt-4 p-4 bg-[hsl(var(--success)/0.08)] dark:bg-[hsl(var(--success)/0.1)] rounded-lg border-2 border-[hsl(var(--success)/0.3)] dark:border-[hsl(var(--success)/0.3)]">
            <div className="flex justify-between items-center">
              <span className="text-lg font-bold text-stone-900 dark:text-stone-100">Total Pieces:</span>
              <span className="text-2xl font-bold text-[hsl(var(--success))]">{totalPcs}</span>
            </div>
          </div>
        </Card>
      )}

      {/* Auto Description Generator */}
      {selectedItems.length > 0 && (
        <Card className="p-6 border-2 border-border">
          <div className="flex justify-between items-start mb-3">
            <h3 className="text-lg font-bold text-stone-900 dark:text-stone-100">Generated Description</h3>
            <Button onClick={copyDescription} variant="outline" className="h-8">
              <Copy className="h-4 w-4 mr-2" />
              Copy
            </Button>
          </div>
          <div className="bg-[#F1ECE3] dark:bg-muted p-4 rounded-lg border border-border">
            <p className="text-sm text-stone-800 dark:text-stone-200 whitespace-pre-wrap">
              {generateDescription()}
            </p>
          </div>
        </Card>
      )}

      {/* Combined Weights */}
      <Card className="p-6 border-2 border-[#D9C9A8] dark:border-[#4A3D2A]">
        <h3 className="text-lg font-bold text-stone-900 dark:text-stone-100 mb-4">Combined Weights (All Items)</h3>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
          <div>
            <Label className="dark:text-stone-300">Gross Weight (gm) *</Label>
            <Input
              type="number"
              step="0.001"
              value={bulkData.grossWeight}
              onChange={(e) => setBulkData(prev => ({ ...prev, grossWeight: e.target.value }))}
              placeholder="124.365"
              className="mt-1 dark:bg-stone-700 dark:text-white dark:border-stone-500"
            />
          </div>
          <div>
            <Label className="dark:text-stone-300">Less Weight (gm)</Label>
            <Input
              type="number"
              step="0.001"
              value={bulkData.lessWeight}
              onChange={(e) => setBulkData(prev => ({ ...prev, lessWeight: e.target.value }))}
              placeholder="2.1"
              className="mt-1 dark:bg-stone-700 dark:text-white dark:border-stone-500"
            />
          </div>
          <div>
            <Label className="dark:text-stone-300">Net Weight (gm) *</Label>
            <Input
              type="number"
              value={bulkData.netWeight}
              readOnly
              className="mt-1 bg-stone-100 dark:bg-stone-700 dark:text-white dark:border-stone-500"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div>
            <Label className="dark:text-stone-300">Purity *</Label>
            <select
              value={bulkData.purity}
              onChange={(e) => setBulkData(prev => ({ ...prev, purity: e.target.value }))}
              className="w-full mt-1 px-3 py-2 border border-stone-300 dark:border-stone-600 rounded-md bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100"
            >
              <option value="999">999 - Pure Gold (24K)</option>
              <option value="92">92% - ~22K Gold</option>
              <option value="84">84% - ~20K Gold</option>
              <option value="76">76% - ~18K Gold</option>
            </select>
          </div>
          <div>
            <Label className="dark:text-stone-300">Wastage (%)</Label>
            <Input
              type="number"
              step="0.01"
              value={bulkData.wastagePercent}
              onChange={(e) => setBulkData(prev => ({ ...prev, wastagePercent: e.target.value }))}
              placeholder="4"
              className="mt-1 dark:bg-stone-700 dark:text-white dark:border-stone-500"
            />
          </div>
          <div>
            <Label className="dark:text-stone-300">Fine Payable (gm)</Label>
            <Input
              type="number"
              value={bulkData.finePayable}
              readOnly
              className="mt-1 bg-[hsl(var(--success)/0.08)] dark:bg-[hsl(var(--success)/0.1)] font-bold dark:text-white dark:border-[hsl(var(--success)/0.3)]"
            />
          </div>
          <div>
            <Label className="dark:text-stone-300">Extra Charges (₹)</Label>
            <Input
              type="number"
              value={bulkData.extraCharges}
              onChange={(e) => setBulkData(prev => ({ ...prev, extraCharges: e.target.value }))}
              placeholder="240"
              className="mt-1 dark:bg-stone-700 dark:text-white dark:border-stone-500"
            />
          </div>
        </div>
      </Card>

      {/* Generate Button */}
      <div className="flex justify-end gap-3">
        <Button
          onClick={handleGenerate}
          disabled={selectedItems.length === 0 || !bulkData.grossWeight}
          className="bg-[hsl(var(--success))] text-white px-8 py-6 text-lg font-semibold shadow-card-lg"
        >
          <Check className="h-5 w-5 mr-2" />
          Generate Bulk Entry
        </Button>
      </div>
    </div>
  );
};

export default BulkEntryHelper;
