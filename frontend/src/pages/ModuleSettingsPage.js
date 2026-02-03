import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { get, post } from '../utils/api';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Switch } from '../components/ui/switch';
import {
  ArrowLeft, Settings, Package, Users, BarChart3,
  CreditCard, ShoppingCart, FileText, Layers
} from 'lucide-react';

const ModuleSettingsPage = () => {
  const navigate = useNavigate();
  const [modules, setModules] = useState([]);
  const [loading, setLoading] = useState(true);
  const [toggling, setToggling] = useState(null);

  const moduleIcons = {
    module1: Package,
    module2: Layers,
    module3: ShoppingCart,
    module4: BarChart3,
    module5: Users,
    customers: Users,
    suppliers: Package,
    jewellery: Package,
    settlements: CreditCard,
    ledger: FileText,
    orders: ShoppingCart,
    inventory: Layers,
    reports: BarChart3
  };

  const fetchModules = async () => {
    try {
      setLoading(true);
      const response = await get('/modules/settings');
      setModules(response.data || []);
    } catch (error) {
      toast.error('Failed to fetch module settings');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchModules();
  }, []);

  const handleToggle = async (moduleId) => {
    setToggling(moduleId);
    try {
      await post(`/modules/${moduleId}/toggle`);
      toast.success('Module setting updated');
      fetchModules();
    } catch (error) {
      toast.error('Failed to update module');
    } finally {
      setToggling(null);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 to-purple-50 dark:from-gray-900 dark:to-gray-900 p-4 md:p-6">
      <div className="max-w-3xl mx-auto">
        <div className="flex items-center gap-4 mb-6">
          <Button variant="ghost" onClick={() => navigate('/')}>
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div>
            <h1 className="text-2xl md:text-3xl font-bold text-slate-800 dark:text-white flex items-center gap-3">
              <Settings className="h-8 w-8 text-purple-600" />
              Module Settings
            </h1>
            <p className="text-slate-600 dark:text-gray-400">Enable or disable system modules</p>
          </div>
        </div>

        <Card className="p-4 mb-6 border-amber-200 bg-amber-50 dark:bg-amber-900/20">
          <p className="text-amber-800 dark:text-amber-200 text-sm">
            <strong>Note:</strong> Disabling a module will hide it from the dashboard and restrict API access.
            Users with that module in their allowed_modules list will lose access.
          </p>
        </Card>

        {loading ? (
          <div className="text-center py-12">Loading modules...</div>
        ) : (
          <div className="space-y-4">
            {modules.map((module) => {
              const Icon = moduleIcons[module.module_id] || Package;
              return (
                <Card key={module.module_id} className="p-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-4">
                      <div className={`p-3 rounded-xl ${module.is_enabled ? 'bg-emerald-100 dark:bg-emerald-900/30' : 'bg-slate-100 dark:bg-gray-700'}`}>
                        <Icon className={`h-6 w-6 ${module.is_enabled ? 'text-emerald-600' : 'text-slate-400'}`} />
                      </div>
                      <div>
                        <h3 className="font-bold text-lg">{module.module_name}</h3>
                        <p className="text-sm text-slate-600 dark:text-gray-400">ID: {module.module_id}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-4">
                      <span className={`text-sm font-medium ${module.is_enabled ? 'text-emerald-600' : 'text-slate-400'}`}>
                        {module.is_enabled ? 'Enabled' : 'Disabled'}
                      </span>
                      <Switch
                        checked={module.is_enabled}
                        onCheckedChange={() => handleToggle(module.module_id)}
                        disabled={toggling === module.module_id}
                      />
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export default ModuleSettingsPage;
