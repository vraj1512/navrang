import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';
import {
  ArrowLeft, CheckSquare, XCircle, CheckCircle2, Clock, Search, User
} from 'lucide-react';
import { toast } from 'sonner';

/**
 * ✅ Approvals Workflow Management
 *
 * Features:
 * - View pending staff submissions
 * - Approve/reject entries with comments
 * - Track approval history
 * - Multi-level approval workflow
 */
const ApprovalsPage = () => {
  const navigate = useNavigate();
  const [approvals, setApprovals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('pending');

  useEffect(() => {
    fetchApprovals();
  }, [statusFilter]);

  const fetchApprovals = async () => {
    setLoading(true);
    try {
      const response = await fetch(`/api/approvals?status=${statusFilter}&page_size=50`, {
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        }
      });

      const data = await response.json();

      if (response.ok) {
        setApprovals(data.approvals || []);
      } else {
        toast.error('Failed to load approvals');
      }
    } catch (error) {
      console.error('Fetch approvals error:', error);
      toast.error('Failed to load approvals');
    } finally {
      setLoading(false);
    }
  };

  const handleApprove = async (approvalId) => {
    const comment = prompt('Add approval comment (optional):');

    try {
      const response = await fetch(`/api/approvals/${approvalId}/approve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        },
        body: JSON.stringify({
          comment: comment || ''
        })
      });

      const data = await response.json();

      if (response.ok) {
        toast.success('Entry approved successfully');
        fetchApprovals();
      } else {
        toast.error(data.detail || 'Failed to approve entry');
      }
    } catch (error) {
      console.error('Approve error:', error);
      toast.error('Failed to approve entry');
    }
  };

  const handleReject = async (approvalId) => {
    const reason = prompt('Reason for rejection (required):');

    if (!reason) {
      toast.error('Rejection reason is required');
      return;
    }

    try {
      const response = await fetch(`/api/approvals/${approvalId}/reject`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        },
        body: JSON.stringify({
          reason: reason
        })
      });

      const data = await response.json();

      if (response.ok) {
        toast.success('Entry rejected');
        fetchApprovals();
      } else {
        toast.error(data.detail || 'Failed to reject entry');
      }
    } catch (error) {
      console.error('Reject error:', error);
      toast.error('Failed to reject entry');
    }
  };

  const filteredApprovals = approvals.filter(approval => {
    const searchLower = searchTerm.toLowerCase();
    return (
      approval.submitted_by?.toLowerCase().includes(searchLower) ||
      approval.entry_type?.toLowerCase().includes(searchLower)
    );
  });

  return (
    <div className="min-h-screen bg-gradient-to-br from-cyan-50 via-blue-50 to-indigo-50 p-6">
      {/* Header */}
      <div className="max-w-6xl mx-auto mb-6">
        <div className="flex items-center gap-4 mb-4">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate('/')}
            className="hover:bg-white/60"
          >
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div className="flex-1">
            <h1 className="text-3xl font-bold text-slate-800 flex items-center gap-3">
              ✅ Approvals
            </h1>
            <p className="text-slate-600 mt-1">
              Review and approve staff submissions
            </p>
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="max-w-6xl mx-auto mb-6">
        <Card className="p-4 bg-white/80 backdrop-blur-sm">
          <div className="flex flex-col md:flex-row gap-4">
            <div className="flex-1">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-gray-400" />
                <Input
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search by staff or entry type..."
                  className="pl-10"
                />
              </div>
            </div>
            <div className="flex gap-2">
              <Button
                variant={statusFilter === 'pending' ? 'default' : 'outline'}
                onClick={() => setStatusFilter('pending')}
                size="sm"
              >
                Pending
              </Button>
              <Button
                variant={statusFilter === 'approved' ? 'default' : 'outline'}
                onClick={() => setStatusFilter('approved')}
                size="sm"
              >
                Approved
              </Button>
              <Button
                variant={statusFilter === 'rejected' ? 'default' : 'outline'}
                onClick={() => setStatusFilter('rejected')}
                size="sm"
              >
                Rejected
              </Button>
            </div>
          </div>
        </Card>
      </div>

      {/* Approvals List */}
      <div className="max-w-6xl mx-auto">
        {loading ? (
          <Card className="p-12 bg-white/80 backdrop-blur-sm text-center">
            <p className="text-gray-500">Loading approvals...</p>
          </Card>
        ) : filteredApprovals.length === 0 ? (
          <Card className="p-12 bg-white/80 backdrop-blur-sm text-center">
            <CheckSquare className="h-16 w-16 mx-auto mb-4 text-gray-300" />
            <p className="text-gray-500 text-lg">No approvals found</p>
            <p className="text-gray-400 text-sm mt-2">All caught up!</p>
          </Card>
        ) : (
          <div className="space-y-4">
            {filteredApprovals.map((approval) => (
              <Card key={approval.id} className="p-4 md:p-6 bg-white/80 backdrop-blur-sm hover:shadow-lg transition-shadow">
                <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                  <div className="flex-1">
                    <div className="flex items-center gap-3 mb-2">
                      <h3 className="text-lg font-bold text-slate-800">
                        {approval.entry_type || 'Entry'} #{approval.entry_id?.slice(0, 8)}
                      </h3>
                      {approval.status === 'approved' ? (
                        <Badge className="bg-green-600 text-white">
                          <CheckCircle2 className="h-3 w-3 mr-1" />
                          Approved
                        </Badge>
                      ) : approval.status === 'rejected' ? (
                        <Badge className="bg-red-600 text-white">
                          <XCircle className="h-3 w-3 mr-1" />
                          Rejected
                        </Badge>
                      ) : (
                        <Badge className="bg-yellow-600 text-white">
                          <Clock className="h-3 w-3 mr-1" />
                          Pending
                        </Badge>
                      )}
                    </div>
                    <div className="text-sm text-gray-600 space-y-1">
                      <p className="flex items-center gap-1">
                        <User className="h-3 w-3" />
                        <strong>Submitted by:</strong> {approval.submitted_by}
                      </p>
                      <p>
                        <strong>Submitted:</strong> {new Date(approval.submitted_at).toLocaleString('en-IN')}
                      </p>
                      {approval.entry_data && (
                        <div className="mt-2 p-3 bg-gray-50 rounded-lg">
                          <p className="text-xs text-gray-500 mb-1">Entry Data:</p>
                          <pre className="text-xs overflow-x-auto">
                            {JSON.stringify(approval.entry_data, null, 2)}
                          </pre>
                        </div>
                      )}
                      {approval.approval_comment && (
                        <p className="text-green-700 mt-2">
                          <strong>Comment:</strong> {approval.approval_comment}
                        </p>
                      )}
                      {approval.rejection_reason && (
                        <p className="text-red-700 mt-2">
                          <strong>Reason:</strong> {approval.rejection_reason}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-col gap-2">
                    {approval.status === 'pending' && (
                      <>
                        <Button
                          size="sm"
                          onClick={() => handleApprove(approval.id)}
                          className="bg-green-600 hover:bg-green-700 text-white"
                        >
                          <CheckCircle2 className="h-4 w-4 mr-1" />
                          Approve
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleReject(approval.id)}
                          className="border-red-300 text-red-600 hover:bg-red-50"
                        >
                          <XCircle className="h-4 w-4 mr-1" />
                          Reject
                        </Button>
                      </>
                    )}
                    {approval.approved_by && (
                      <p className="text-xs text-gray-500 text-center">
                        By {approval.approved_by}
                      </p>
                    )}
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default ApprovalsPage;
