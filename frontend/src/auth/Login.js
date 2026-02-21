import React, { useState, useEffect } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { toast } from 'sonner';
import { Eye, EyeOff, Sparkles, Fingerprint } from 'lucide-react';
import { loginBiometric, getBiometricName, isPlatformAuthenticatorAvailable, getBiometricUsers } from '../utils/webauthn';

const Login = () => {
  const { login, loginWithBiometric, isAuthenticated } = useAuth();
  const [formData, setFormData] = useState({
    username: '',
    password: '',
    rememberMe: false
  });
  const [isLoading, setIsLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [loginMethod, setLoginMethod] = useState('password'); // 'password' or 'biometric'
  const [biometricSupported, setBiometricSupported] = useState(false);
  const [biometricName, setBiometricName] = useState('Biometric Login');
  const [biometricUsername, setBiometricUsername] = useState('');
  const [biometricUsers, setBiometricUsers] = useState([]);
  const [loadingUsers, setLoadingUsers] = useState(false);

  // Check if biometric authentication is available
  useEffect(() => {
    const checkBiometricSupport = async () => {
      const isAvailable = await isPlatformAuthenticatorAvailable();
      setBiometricSupported(isAvailable);

      if (isAvailable) {
        setBiometricName(getBiometricName());
      }
    };

    checkBiometricSupport();
  }, []);

  // Fetch biometric users when biometric tab is selected
  useEffect(() => {
    const fetchUsers = async () => {
      if (loginMethod === 'biometric' && biometricUsers.length === 0) {
        setLoadingUsers(true);
        const result = await getBiometricUsers();
        if (result.success) {
          setBiometricUsers(result.users);
          // Auto-select first user if available
          if (result.users.length > 0) {
            setBiometricUsername(result.users[0].username);
          }
        }
        setLoadingUsers(false);
      }
    };

    fetchUsers();
  }, [loginMethod, biometricUsers.length]);

  if (isAuthenticated) {
    return <Navigate to="/" replace />;
  }

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setIsLoading(true);

    try {
      const result = await login(formData.username, formData.password, formData.rememberMe);

      if (result.success) {
        toast.success(`Welcome back, ${result.user.full_name}!`);

        // Redirect to role-based dashboard
        const role = result.user.role;
        if (role === 'karigar') {
          window.location.href = '/karigar-dashboard';
        } else if (role === 'staff') {
          window.location.href = '/staff-dashboard';
        } else {
          // Admin stays on main dashboard
          window.location.href = '/';
        }
      } else {
        toast.error(result.error);
      }
    } catch (error) {
      toast.error('Login failed. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleBiometricLogin = async () => {
    if (!biometricUsername || biometricUsername.trim() === '') {
      toast.error('Please enter your username');
      return;
    }

    setIsLoading(true);

    try {
      const result = await loginBiometric(biometricUsername);

      if (result.success) {
        // Call the context function to save user state
        if (loginWithBiometric) {
          await loginWithBiometric(result.user);
        }
        toast.success(`Welcome back, ${result.user.full_name}!`);

        // Redirect to role-based dashboard
        const role = result.user.role;
        if (role === 'karigar') {
          window.location.href = '/karigar-dashboard';
        } else if (role === 'staff') {
          window.location.href = '/staff-dashboard';
        } else {
          // Admin stays on main dashboard
          window.location.href = '/';
        }
      } else {
        toast.error(result.error);
      }
    } catch (error) {
      console.error('Biometric login error:', error);
      toast.error('Biometric login failed. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-emerald-50 via-green-50 to-teal-50 dark:from-gray-900 dark:via-gray-800 dark:to-gray-900 flex items-center justify-center p-4 transition-colors duration-200">
      {/* Decorative background elements */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute top-20 left-10 w-72 h-72 bg-emerald-200/30 dark:bg-emerald-500/10 rounded-full blur-3xl"></div>
        <div className="absolute bottom-20 right-10 w-96 h-96 bg-green-200/30 dark:bg-green-500/10 rounded-full blur-3xl"></div>
      </div>

      <div className="w-full max-w-md relative z-10">
        {/* Logo and Header */}
        <div className="text-center mb-8 animate-fade-in">
          {/* Logo with Navrang Image */}
          <div className="inline-flex items-center justify-center w-24 h-24 bg-gradient-to-br from-emerald-600 to-green-600 dark:from-emerald-500 dark:to-green-500 rounded-2xl mb-4 shadow-2xl relative overflow-hidden">
            <div className="absolute inset-0 bg-gradient-to-tr from-white/20 to-transparent"></div>
            <img
              src="/logo192.png"
              alt="Navrang Jewellers"
              className="w-16 h-16 object-contain relative z-10"
            />
            <Sparkles className="w-6 h-6 text-amber-300 absolute top-2 right-2" />
          </div>

          <h1 className="text-4xl font-bold bg-gradient-to-r from-emerald-800 to-green-700 dark:from-emerald-400 dark:to-green-400 bg-clip-text text-transparent mb-2">
            Navrang Jewellers
          </h1>
          <p className="text-gray-600 dark:text-gray-400">Business Management System</p>
        </div>

        {/* Login Card */}
        <div className="bg-white dark:bg-gray-800 rounded-3xl shadow-2xl p-8 border border-emerald-100 dark:border-gray-700 backdrop-blur-sm animate-slide-up transition-colors duration-200">
          <div className="mb-8">
            <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">Welcome Back</h2>
            <p className="text-gray-600 dark:text-gray-400">Sign in to manage your jewellery business</p>
          </div>

          {/* Login Method Tabs */}
          {biometricSupported && (
            <div className="flex gap-2 mb-6 p-1 bg-gray-100 dark:bg-gray-700 rounded-xl">
              <button
                type="button"
                onClick={() => setLoginMethod('password')}
                className={`flex-1 py-2.5 px-4 rounded-lg font-medium text-sm transition-all ${
                  loginMethod === 'password'
                    ? 'bg-white dark:bg-gray-600 text-emerald-600 dark:text-emerald-400 shadow-md'
                    : 'text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white'
                }`}
              >
                Password
              </button>
              <button
                type="button"
                onClick={() => setLoginMethod('biometric')}
                className={`flex-1 py-2.5 px-4 rounded-lg font-medium text-sm transition-all flex items-center justify-center gap-2 ${
                  loginMethod === 'biometric'
                    ? 'bg-white dark:bg-gray-600 text-emerald-600 dark:text-emerald-400 shadow-md'
                    : 'text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white'
                }`}
              >
                <Fingerprint className="w-4 h-4" />
                {biometricName}
              </button>
            </div>
          )}

          {/* Password Login Form */}
          {loginMethod === 'password' && (
            <form onSubmit={handleSubmit} className="space-y-6">
              {/* Username Field */}
              <div>
                <label htmlFor="username" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Username
                </label>
                <input
                  type="text"
                  id="username"
                  name="username"
                  value={formData.username}
                  onChange={handleChange}
                  required
                  className="w-full px-4 py-3 border-2 border-gray-200 dark:border-gray-600 rounded-xl focus:ring-2 focus:ring-emerald-500 dark:focus:ring-emerald-400 focus:border-emerald-500 dark:focus:border-emerald-400 transition-all text-base placeholder-gray-400 dark:placeholder-gray-500 hover:border-emerald-300 dark:hover:border-emerald-500 bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                  placeholder="Enter your username"
                  autoComplete="username"
                />
              </div>

              {/* Password Field */}
              <div>
                <label htmlFor="password" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Password
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? "text" : "password"}
                    id="password"
                    name="password"
                    value={formData.password}
                    onChange={handleChange}
                    required
                    className="w-full px-4 py-3 pr-12 border-2 border-gray-200 dark:border-gray-600 rounded-xl focus:ring-2 focus:ring-emerald-500 dark:focus:ring-emerald-400 focus:border-emerald-500 dark:focus:border-emerald-400 transition-all text-base placeholder-gray-400 dark:placeholder-gray-500 hover:border-emerald-300 dark:hover:border-emerald-500 bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                    placeholder="Enter your password"
                    autoComplete="current-password"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute inset-y-0 right-0 flex items-center pr-4 text-gray-400 dark:text-gray-500 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors"
                  >
                    {showPassword ? (
                      <EyeOff className="w-5 h-5" />
                    ) : (
                      <Eye className="w-5 h-5" />
                    )}
                  </button>
                </div>
              </div>

              {/* Remember Me */}
              <div className="flex items-center">
                <input
                  type="checkbox"
                  id="rememberMe"
                  name="rememberMe"
                  checked={formData.rememberMe}
                  onChange={handleChange}
                  className="w-4 h-4 text-emerald-600 dark:text-emerald-500 border-gray-300 dark:border-gray-600 rounded focus:ring-emerald-500 dark:focus:ring-emerald-400 bg-white dark:bg-gray-700"
                />
                <label htmlFor="rememberMe" className="ml-2 text-sm text-gray-600 dark:text-gray-400">
                  Remember me for 30 days
                </label>
              </div>

              {/* Submit Button */}
              <button
                type="submit"
                disabled={isLoading || !formData.username || !formData.password}
                className="w-full bg-gradient-to-r from-emerald-600 to-green-600 dark:from-emerald-500 dark:to-green-500 text-white py-3.5 px-4 rounded-xl font-semibold text-lg hover:from-emerald-700 hover:to-green-700 dark:hover:from-emerald-600 dark:hover:to-green-600 focus:outline-none focus:ring-2 focus:ring-emerald-500 dark:focus:ring-emerald-400 focus:ring-offset-2 dark:focus:ring-offset-gray-800 transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed shadow-lg hover:shadow-xl transform hover:-translate-y-0.5"
              >
                {isLoading ? (
                  <div className="flex items-center justify-center">
                    <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white mr-2"></div>
                    <span>Signing in...</span>
                  </div>
                ) : (
                  <span className="flex items-center justify-center">
                    <img src="/logo96.png" alt="" className="w-5 h-5 mr-2" />
                    Sign In
                  </span>
                )}
              </button>
            </form>
          )}

          {/* Biometric Login Form */}
          {loginMethod === 'biometric' && (
            <div className="space-y-6">
              {/* Biometric Icon */}
              <div className="flex justify-center py-4">
                <div className="relative">
                  <div className="w-24 h-24 bg-gradient-to-br from-emerald-500 to-green-500 dark:from-emerald-600 dark:to-green-600 rounded-3xl flex items-center justify-center shadow-2xl animate-pulse-slow">
                    <Fingerprint className="w-12 h-12 text-white" />
                  </div>
                  <div className="absolute -top-1 -right-1">
                    <Sparkles className="w-7 h-7 text-amber-400 drop-shadow-lg animate-spin-slow" />
                  </div>
                </div>
              </div>

              {/* Username Field for Biometric */}
              <div>
                <label htmlFor="biometric-username" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Select User
                </label>
                {loadingUsers ? (
                  <div className="w-full px-4 py-3 border-2 border-gray-200 dark:border-gray-600 rounded-xl bg-gray-50 dark:bg-gray-700 flex items-center gap-2">
                    <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-emerald-600"></div>
                    <span className="text-gray-500 dark:text-gray-400">Loading users...</span>
                  </div>
                ) : biometricUsers.length === 0 ? (
                  <div className="w-full px-4 py-3 border-2 border-amber-200 dark:border-amber-800 rounded-xl bg-amber-50 dark:bg-amber-900/20">
                    <p className="text-sm text-amber-700 dark:text-amber-300">
                      No users have biometric login enabled yet.
                    </p>
                  </div>
                ) : (
                  <select
                    id="biometric-username"
                    value={biometricUsername}
                    onChange={(e) => setBiometricUsername(e.target.value)}
                    required
                    className="w-full px-4 py-3 border-2 border-gray-200 dark:border-gray-600 rounded-xl focus:ring-2 focus:ring-emerald-500 dark:focus:ring-emerald-400 focus:border-emerald-500 dark:focus:border-emerald-400 transition-all text-base hover:border-emerald-300 dark:hover:border-emerald-500 bg-white dark:bg-gray-700 text-gray-900 dark:text-white cursor-pointer"
                  >
                    <option value="" disabled>Select your username</option>
                    {biometricUsers.map((user) => (
                      <option key={user.username} value={user.username}>
                        {user.full_name} ({user.username})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {/* Info Text */}
              <div className="bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-100 dark:border-emerald-800 rounded-xl p-4">
                <p className="text-sm text-emerald-800 dark:text-emerald-300 text-center">
                  <Fingerprint className="w-5 h-5 inline mr-1" />
                  Click below to authenticate with <span className="font-semibold">{biometricName}</span>
                </p>
              </div>

              {/* Biometric Login Button */}
              <button
                type="button"
                onClick={handleBiometricLogin}
                disabled={isLoading || !biometricUsername || biometricUsers.length === 0}
                className="w-full bg-gradient-to-r from-emerald-600 to-green-600 dark:from-emerald-500 dark:to-green-500 text-white py-3.5 px-4 rounded-xl font-semibold text-lg hover:from-emerald-700 hover:to-green-700 dark:hover:from-emerald-600 dark:hover:to-green-600 focus:outline-none focus:ring-2 focus:ring-emerald-500 dark:focus:ring-emerald-400 focus:ring-offset-2 dark:focus:ring-offset-gray-800 transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed shadow-lg hover:shadow-xl transform hover:-translate-y-0.5"
              >
                {isLoading ? (
                  <div className="flex items-center justify-center">
                    <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white mr-2"></div>
                    <span>Authenticating...</span>
                  </div>
                ) : (
                  <span className="flex items-center justify-center gap-2">
                    <Fingerprint className="w-5 h-5" />
                    Login with {biometricName}
                  </span>
                )}
              </button>

              {/* Privacy Note */}
              <p className="text-xs text-center text-gray-500 dark:text-gray-400">
                🔒 Your biometric data stays on your device and is never sent to our servers
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="text-center mt-8">
          <p className="text-sm text-gray-500 dark:text-gray-400">
            © {new Date().getFullYear()} Navrang Jewellers. All rights reserved.
          </p>
          <p className="text-xs text-gray-400 dark:text-gray-500 mt-2">
            Choksi Bazar, Junagadh, Gujarat
          </p>
        </div>
      </div>

      {/* Animations */}
      <style jsx>{`
        @keyframes fade-in {
          from {
            opacity: 0;
            transform: translateY(-10px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }

        @keyframes slide-up {
          from {
            opacity: 0;
            transform: translateY(20px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }

        @keyframes pulse-slow {
          0%, 100% {
            transform: scale(1);
            opacity: 1;
          }
          50% {
            transform: scale(1.05);
            opacity: 0.9;
          }
        }

        @keyframes spin-slow {
          from {
            transform: rotate(0deg);
          }
          to {
            transform: rotate(360deg);
          }
        }

        .animate-fade-in {
          animation: fade-in 0.6s ease-out;
        }

        .animate-slide-up {
          animation: slide-up 0.6s ease-out 0.2s backwards;
        }

        .animate-pulse-slow {
          animation: pulse-slow 3s ease-in-out infinite;
        }

        .animate-spin-slow {
          animation: spin-slow 8s linear infinite;
        }
      `}</style>
    </div>
  );
};

export default Login;
