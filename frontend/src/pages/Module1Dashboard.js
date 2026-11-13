import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { Card } from '../components/ui/card';
import { Users, Sparkles, HandCoins, BarChart3, Archive, ChevronRight } from 'lucide-react';

const Module1Dashboard = () => {
  const navigate = useNavigate();
  const { user } = useAuth();

  const moduleFeatures = [
    {
      id: 1,
      title: 'Supplier Management',
      description: 'Add, edit & manage suppliers',
      icon: Users,
      path: '/supplier-master',
      requiredRoles: ['admin', 'staff', 'karigar'],
    },
    {
      id: 2,
      title: 'Jewellery Entry',
      description: 'Record new jewellery entries',
      icon: Sparkles,
      path: '/jewellery-entry',
      requiredRoles: ['admin', 'staff', 'karigar'],
    },
    {
      id: 3,
      title: 'Settlement Form',
      description: 'Create payment settlements',
      icon: HandCoins,
      path: '/settlement',
      requiredRoles: ['admin', 'staff'],
    },
    {
      id: 4,
      title: 'Ledger View',
      description: 'View balances & entries',
      icon: BarChart3,
      path: '/ledger',
      requiredRoles: ['admin', 'staff'],
    },
    {
      id: 5,
      title: 'Purge Module',
      description: 'Archive settled accounts',
      icon: Archive,
      path: '/purge',
      requiredRoles: ['admin'],
    }
  ];

  const hasAccess = (requiredRoles) => {
    if (!user) return false;
    return requiredRoles.includes(user.role);
  };

  const handleModuleClick = (modulePath) => {
    navigate(modulePath);
  };

  const availableModules = moduleFeatures.filter(module => hasAccess(module.requiredRoles));

  return (
    <div className="min-h-screen bg-background transition-colors">
      <div className="container mx-auto px-4 py-6">
        {/* Header */}
        <div className="mb-8">
          <h1 className="text-2xl font-semibold text-foreground mb-2">
            Module 1 — Supplier Operations
          </h1>
          <p className="text-sm text-muted-foreground max-w-2xl">
            Manage your suppliers, record jewellery entries, create settlements, and track all your business transactions in one place.
          </p>
        </div>

        {/* Module Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {availableModules.map((module) => (
            <Card
              key={module.id}
              className="border border-border hover:border-foreground/15 transition-colors duration-200 hover:shadow-card-hover cursor-pointer group bg-card"
              onClick={() => handleModuleClick(module.path)}
            >
              <div className="p-5">
                <div className="w-11 h-11 rounded-xl bg-muted grid place-items-center mb-3">
                  <module.icon className="w-5 h-5 text-[#5C4A3F] dark:text-[#CBBBA9]" />
                </div>
                <h3 className="text-base font-semibold text-foreground mb-1">{module.title}</h3>
                <p className="text-muted-foreground text-sm">{module.description}</p>
              </div>

              <div className="px-5 pb-4">
                <div className="flex items-center justify-between">
                  <span className="px-2 py-1 bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))] text-xs rounded-full font-medium">
                    Active
                  </span>
                  <ChevronRight className="w-5 h-5 text-muted-foreground group-hover:text-[#7A591D] dark:group-hover:text-[#C89B4B] transition-colors" />
                </div>
              </div>
            </Card>
          ))}
        </div>

        {/* Quick Stats */}
        <div className="mt-10 grid grid-cols-1 md:grid-cols-3 gap-4">
          <Card className="p-5 border border-border text-center bg-card">
            <div className="text-xl font-semibold text-[#7A591D] dark:text-[#C89B4B] mb-1">Active</div>
            <div className="text-sm text-muted-foreground">All systems operational</div>
          </Card>
          <Card className="p-5 border border-border text-center bg-card">
            <div className="text-xl font-semibold text-foreground mb-1 capitalize">{user?.role}</div>
            <div className="text-sm text-muted-foreground">Your access level</div>
          </Card>
          <Card className="p-5 border border-border text-center bg-card">
            <div className="text-xl font-semibold text-foreground mb-1 tabular-nums">{availableModules.length}</div>
            <div className="text-sm text-muted-foreground">Available features</div>
          </Card>
        </div>

        {/* Role-based messaging */}
        {user?.role === 'karigar' && (
          <div className="mt-8 bg-muted border border-border rounded-card p-4">
            <h4 className="font-medium text-foreground mb-2">Karigar Access</h4>
            <p className="text-muted-foreground text-sm">
              You have access to Supplier Management and Jewellery Entry features.
              Contact admin for additional permissions.
            </p>
          </div>
        )}
      </div>
    </div>
  );
};

export default Module1Dashboard;