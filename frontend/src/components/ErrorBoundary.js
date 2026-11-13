import React from 'react';
import { Button } from './ui/button';
import { Card } from './ui/card';

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null, errorInfo: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true };
  }

  componentDidCatch(error, errorInfo) {
    console.error('ErrorBoundary caught an error:', error, errorInfo);
    this.setState({
      error,
      errorInfo
    });
  }

  handleReload = () => {
    window.location.reload();
  };

  handleGoHome = () => {
    // Leave a failed lazy route so the shell can boot a clean dashboard.
    window.location.replace('/');
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] flex items-center justify-center p-4">
          <Card className="max-w-2xl w-full p-8 border border-[hsl(var(--destructive)/0.3)] shadow-lg">
            <div className="text-center mb-6">
              <div className="w-20 h-20 bg-[hsl(var(--destructive)/0.08)] rounded-full flex items-center justify-center mx-auto mb-4">
                <svg className="w-10 h-10 text-destructive" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                </svg>
              </div>
              <h1 className="text-2xl font-bold text-stone-900 dark:text-stone-100 mb-2">
                Oops! Something went wrong
              </h1>
              <p className="text-stone-600 dark:text-stone-300 mb-4">
                We encountered an unexpected error. Don't worry, your data is safe.
              </p>
            </div>

            {process.env.NODE_ENV === 'development' && this.state.error && (
              <div className="mb-6 bg-[hsl(var(--destructive)/0.08)] border border-[hsl(var(--destructive)/0.3)] rounded-lg p-4">
                <h3 className="font-semibold text-destructive mb-2">Error Details (Development Mode):</h3>
                <pre className="text-xs text-destructive overflow-auto max-h-40 whitespace-pre-wrap">
                  {this.state.error.toString()}
                  {this.state.errorInfo && this.state.errorInfo.componentStack}
                </pre>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-3">
              <Button
                onClick={this.handleReload}
                className="flex-1 bg-[#B58A3A] hover:bg-[#9C7530] text-white py-3"
              >
                🔄 Reload Page
              </Button>
              <Button
                onClick={this.handleGoHome}
                className="flex-1 bg-[#F1ECE3] dark:bg-[#2A231D] hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] text-[#1F1612] dark:text-[#F1EAE0] py-3"
              >
                🏠 Go to Dashboard
              </Button>
            </div>

            <div className="mt-6 p-4 bg-[#F1ECE3] dark:bg-[#2A231D] border border-border rounded-lg">
              <h4 className="font-semibold text-[#5C4A3F] dark:text-[#CBBBA9] mb-2">Need Help?</h4>
              <ul className="text-sm text-[#5C4A3F] dark:text-[#CBBBA9] space-y-1">
                <li>• Try refreshing the page</li>
                <li>• Clear your browser cache and cookies</li>
                <li>• Try accessing from a different browser</li>
                <li>• Contact support if the problem persists</li>
              </ul>
            </div>
          </Card>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
