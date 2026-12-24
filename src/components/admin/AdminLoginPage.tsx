import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { AuthFrame } from '@/components/auth/AuthFrame';
import { AlertCircle, Loader2, Shield } from 'lucide-react';
import { adminAPI, setAdminKey } from '@/lib/api/admin';

export function AdminLoginPage() {
  const [adminKey, setAdminKeyState] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);

    try {
      const isValid = await adminAPI.verifyKey(adminKey.trim());
      if (isValid) {
        setAdminKey(adminKey.trim());
        window.location.href = '/admin';
      } else {
        setError('Invalid admin key');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to verify admin key');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthFrame
      title="Admin portal"
      subtitle="Full control of the platform, for its operators only."
      tagline="Every organization on this server."
    >
      <form onSubmit={handleLogin} className="stack-y-4">
        {error && (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <div>
          <label htmlFor="adminKey" className="text-sm font-medium">
            Admin API Key
          </label>
          <Input
            id="adminKey"
            type="password"
            placeholder="Enter admin key..."
            value={adminKey}
            onChange={(e) => setAdminKeyState(e.target.value)}
            required
            disabled={isLoading}
            className="mt-1 font-mono"
            autoComplete="off"
          />
          <p className="mt-1 text-xs text-muted-foreground">
            This is the ADMIN_API_KEY configured on the server
          </p>
        </div>

        <Button type="submit" className="w-full" disabled={isLoading || !adminKey}>
          {isLoading ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Verifying...
            </>
          ) : (
            <>
              <Shield className="mr-2 h-4 w-4" />
              Access Admin Portal
            </>
          )}
        </Button>

        <div className="text-center">
          <a href="/" className="text-sm text-muted-foreground hover:text-foreground">
            Back to Dashboard Login
          </a>
        </div>
      </form>
    </AuthFrame>
  );
}
