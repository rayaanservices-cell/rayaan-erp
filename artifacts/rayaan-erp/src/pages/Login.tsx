import React from 'react';
import { useLocation } from 'wouter';
import { useLogin, getGetMeQueryKey } from '@workspace/api-client-react';
import { useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Button, Input, Label, Card, CardHeader, CardTitle, CardContent } from '../components/ui';

export default function Login() {
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const loginMutation = useLogin();
  const { register, handleSubmit, formState: { errors } } = useForm({
    defaultValues: { username: '', password: '' }
  });

  const onSubmit = (data: any) => {
    loginMutation.mutate({ data }, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getGetMeQueryKey() });
        setLocation('/dashboard');
      }
    });
  };

  return (
    <div className="min-h-screen w-full flex items-center justify-center bg-slate-900 relative overflow-hidden">
      {/* Decorative background elements */}
      <div className="absolute top-0 left-0 w-full h-full overflow-hidden pointer-events-none">
        <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] rounded-full bg-primary/20 blur-[100px]" />
        <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] rounded-full bg-blue-500/20 blur-[100px]" />
      </div>
      
      <Card className="w-full max-w-md shadow-2xl border-slate-800 bg-slate-950/80 backdrop-blur-xl relative z-10 text-slate-100">
        <CardHeader className="space-y-4 text-center pb-8 border-b border-slate-800/50">
          <div className="mx-auto w-16 h-16 rounded-xl bg-primary flex items-center justify-center shadow-lg shadow-primary/20">
            <span className="text-3xl font-black text-white">R</span>
          </div>
          <div>
            <CardTitle className="text-3xl font-bold tracking-tight">Rayaan ERP</CardTitle>
            <p className="text-sm text-slate-400 mt-2 font-medium tracking-wide uppercase">Factory Command Center</p>
          </div>
        </CardHeader>
        <CardContent className="pt-8">
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
            <div className="space-y-2">
              <Label className="text-slate-300">Username</Label>
              <Input 
                {...register('username', { required: true })} 
                className="bg-slate-900 border-slate-700 text-slate-100 focus-visible:ring-primary h-12"
                placeholder="Enter your username"
              />
            </div>
            <div className="space-y-2">
              <Label className="text-slate-300">Password</Label>
              <Input 
                type="password" 
                {...register('password', { required: true })} 
                className="bg-slate-900 border-slate-700 text-slate-100 focus-visible:ring-primary h-12"
                placeholder="••••••••"
              />
            </div>
            {loginMutation.isError && (
              <p className="text-sm text-red-400 font-medium">Invalid credentials. Please try again.</p>
            )}
            <Button 
              type="submit" 
              className="w-full h-12 text-base font-bold tracking-wide" 
              disabled={loginMutation.isPending}
            >
              {loginMutation.isPending ? 'Authenticating...' : 'Sign In'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
