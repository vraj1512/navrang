import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { ArrowLeft, MessageSquare, Loader2, CheckCircle2, XCircle, RefreshCw, Send } from 'lucide-react';
import { toast } from 'sonner';

/**
 * 📱 WhatsApp Web Connection Manager
 *
 * - Display QR code for scanning
 * - Auto-refresh authentication status
 * - Test message functionality
 * - Connection management
 */
const WhatsAppConnection = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [qrCode, setQrCode] = useState(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState('disconnected');
  const [testPhone, setTestPhone] = useState('');
  const [testMessage, setTestMessage] = useState('');
  const [sendingTest, setSendingTest] = useState(false);

  useEffect(() => {
    checkStatus();
  }, []);

  useEffect(() => {
    // Auto-refresh status every 3 seconds if not authenticated
    let interval;
    if (!isAuthenticated && qrCode) {
      interval = setInterval(() => {
        checkAuth();
      }, 3000);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [isAuthenticated, qrCode]);

  const checkStatus = async () => {
    try {
      const response = await fetch('/api/whatsapp-web/status', {
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        }
      });

      const data = await response.json();

      if (response.ok) {
        setIsAuthenticated(data.is_authenticated);
        setConnectionStatus(data.status);
      }
    } catch (error) {
      console.error('Status check error:', error);
    }
  };

  const initializeWhatsApp = async () => {
    setLoading(true);
    try {
      const response = await fetch('/api/whatsapp-web/initialize', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        }
      });

      const data = await response.json();

      if (response.ok && data.success) {
        if (data.is_authenticated) {
          setIsAuthenticated(true);
          setConnectionStatus('connected');
          toast.success('Already authenticated!');
        } else if (data.qr_code) {
          setQrCode(data.qr_code);
          toast.success('QR Code generated! Please scan with WhatsApp');
        }
      } else {
        toast.error(data.detail || 'Failed to initialize WhatsApp Web');
      }
    } catch (error) {
      console.error('Initialize error:', error);
      toast.error('Failed to initialize WhatsApp Web');
    } finally {
      setLoading(false);
    }
  };

  const checkAuth = async () => {
    try {
      const response = await fetch('/api/whatsapp-web/check-auth', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        }
      });

      const data = await response.json();

      if (response.ok && data.is_authenticated) {
        setIsAuthenticated(true);
        setConnectionStatus('connected');
        setQrCode(null);
        toast.success('WhatsApp connected successfully!');
      }
    } catch (error) {
      console.error('Auth check error:', error);
    }
  };

  const disconnect = async () => {
    try {
      const response = await fetch('/api/whatsapp-web/disconnect', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        }
      });

      if (response.ok) {
        setIsAuthenticated(false);
        setConnectionStatus('disconnected');
        setQrCode(null);
        toast.success('WhatsApp disconnected');
      }
    } catch (error) {
      console.error('Disconnect error:', error);
      toast.error('Failed to disconnect');
    }
  };

  const sendTestMessage = async () => {
    if (!testPhone || !testMessage) {
      toast.error('Please enter phone number and message');
      return;
    }

    setSendingTest(true);
    try {
      const response = await fetch('/api/whatsapp-web/send-message', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        },
        body: JSON.stringify({
          phone: testPhone,
          message: testMessage
        })
      });

      const data = await response.json();

      if (response.ok && data.success) {
        toast.success('Test message sent successfully!');
        setTestPhone('');
        setTestMessage('');
      } else {
        toast.error(data.detail || 'Failed to send message');
      }
    } catch (error) {
      console.error('Send message error:', error);
      toast.error('Failed to send test message');
    } finally {
      setSendingTest(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-green-50 via-emerald-50 to-teal-50 p-6">
      {/* Header */}
      <div className="max-w-4xl mx-auto mb-6">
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
              📱 WhatsApp Web Connection
            </h1>
            <p className="text-slate-600 mt-1">
              Connect WhatsApp to enable bulk messaging
            </p>
          </div>
        </div>
      </div>

      {/* Connection Status Card */}
      <div className="max-w-4xl mx-auto mb-6">
        <Card className="p-6 bg-white/80 backdrop-blur-sm">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <div className={`p-3 rounded-full ${isAuthenticated ? 'bg-green-100' : 'bg-gray-100'}`}>
                <MessageSquare className={`h-6 w-6 ${isAuthenticated ? 'text-green-600' : 'text-gray-400'}`} />
              </div>
              <div>
                <h3 className="font-bold text-lg text-slate-800">Connection Status</h3>
                <div className="flex items-center gap-2 mt-1">
                  {isAuthenticated ? (
                    <>
                      <CheckCircle2 className="h-4 w-4 text-green-600" />
                      <span className="text-green-600 font-semibold">Connected</span>
                    </>
                  ) : (
                    <>
                      <XCircle className="h-4 w-4 text-gray-400" />
                      <span className="text-gray-600">Disconnected</span>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="flex gap-2">
              {!isAuthenticated ? (
                <Button
                  onClick={initializeWhatsApp}
                  disabled={loading || qrCode}
                  className="bg-gradient-to-r from-green-600 to-emerald-600 hover:from-green-700 hover:to-emerald-700 text-white"
                >
                  {loading ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      Initializing...
                    </>
                  ) : qrCode ? (
                    'Waiting for scan...'
                  ) : (
                    <>
                      <MessageSquare className="h-4 w-4 mr-2" />
                      Connect WhatsApp
                    </>
                  )}
                </Button>
              ) : (
                <>
                  <Button
                    variant="outline"
                    onClick={checkStatus}
                    className="border-gray-300"
                  >
                    <RefreshCw className="h-4 w-4 mr-2" />
                    Refresh
                  </Button>
                  <Button
                    variant="outline"
                    onClick={disconnect}
                    className="border-red-300 text-red-600 hover:bg-red-50"
                  >
                    Disconnect
                  </Button>
                </>
              )}
            </div>
          </div>
        </Card>
      </div>

      {/* QR Code Display */}
      {qrCode && !isAuthenticated && (
        <div className="max-w-4xl mx-auto mb-6">
          <Card className="p-8 bg-white/80 backdrop-blur-sm text-center">
            <h2 className="text-2xl font-bold text-slate-800 mb-4">
              Scan QR Code with WhatsApp
            </h2>
            <div className="bg-white p-6 rounded-lg inline-block mb-6 shadow-lg">
              <img
                src={qrCode}
                alt="WhatsApp QR Code"
                className="w-64 h-64 md:w-80 md:h-80"
              />
            </div>
            <div className="text-left max-w-md mx-auto">
              <h3 className="font-bold mb-2 text-slate-700">Instructions:</h3>
              <ol className="list-decimal list-inside space-y-2 text-sm text-slate-600">
                <li>Open WhatsApp on your phone</li>
                <li>Tap Menu (⋮) → Linked devices</li>
                <li>Tap "Link a device"</li>
                <li>Scan this QR code</li>
                <li>Wait for connection to establish</li>
              </ol>
            </div>
            <div className="mt-6">
              <Badge className="bg-blue-500 text-white animate-pulse">
                Auto-refreshing status...
              </Badge>
            </div>
          </Card>
        </div>
      )}

      {/* Test Message Section */}
      {isAuthenticated && (
        <div className="max-w-4xl mx-auto">
          <Card className="p-6 bg-white/80 backdrop-blur-sm">
            <h3 className="text-xl font-bold text-slate-800 mb-4">
              Send Test Message
            </h3>
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-2">
                  Phone Number (with country code)
                </label>
                <input
                  type="text"
                  value={testPhone}
                  onChange={(e) => setTestPhone(e.target.value)}
                  placeholder="919876543210"
                  className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent"
                />
                <p className="text-xs text-slate-500 mt-1">
                  Format: Country code + number (no + or spaces)
                </p>
              </div>

              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-2">
                  Message
                </label>
                <textarea
                  value={testMessage}
                  onChange={(e) => setTestMessage(e.target.value)}
                  placeholder="Hello from Navrang Jewellers!"
                  rows={4}
                  className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent"
                />
              </div>

              <Button
                onClick={sendTestMessage}
                disabled={sendingTest || !testPhone || !testMessage}
                className="w-full bg-gradient-to-r from-green-600 to-emerald-600 hover:from-green-700 hover:to-emerald-700 text-white"
              >
                {sendingTest ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Sending...
                  </>
                ) : (
                  <>
                    <Send className="h-4 w-4 mr-2" />
                    Send Test Message
                  </>
                )}
              </Button>
            </div>
          </Card>
        </div>
      )}

      {/* Info Card */}
      <div className="max-w-4xl mx-auto mt-6">
        <Card className="p-6 bg-gradient-to-br from-blue-50 to-cyan-50 border-2 border-blue-200">
          <h3 className="font-bold text-blue-900 mb-3">About WhatsApp Web Connection</h3>
          <ul className="space-y-2 text-sm text-blue-800">
            <li>✓ Connect your WhatsApp account to enable bulk messaging campaigns</li>
            <li>✓ The connection stays active even if you close this page</li>
            <li>✓ You'll see "Navrang Jewellers Web" in your Linked Devices</li>
            <li>✓ Use the Bulk WhatsApp module to create and send campaigns</li>
            <li>✓ Test messages help verify the connection is working</li>
          </ul>
        </Card>
      </div>
    </div>
  );
};

export default WhatsAppConnection;
