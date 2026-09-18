'use client';

import { useCallback, useRef, useState } from 'react';
import { AlertTriangle, HelpCircle } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

type ConfirmationOptions = {
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
};

type PendingConfirmation = ConfirmationOptions & {
  resolve: (confirmed: boolean) => void;
};

export function useConfirmationDialog() {
  const [pending, setPending] = useState<PendingConfirmation | null>(null);
  const pendingRef = useRef<PendingConfirmation | null>(null);

  const settle = useCallback((confirmed: boolean) => {
    const current = pendingRef.current;
    pendingRef.current = null;
    setPending(null);
    current?.resolve(confirmed);
  }, []);

  const confirm = useCallback((options: ConfirmationOptions) =>
    new Promise<boolean>((resolve) => {
      pendingRef.current?.resolve(false);
      const next = { ...options, resolve };
      pendingRef.current = next;
      setPending(next);
    }), []);

  const confirmationDialog = <AlertDialog
    open={Boolean(pending)}
    onOpenChange={(open) => { if (!open && pending) settle(false); }}
  >
    <AlertDialogContent size="default" className="confirmation-dialog-content">
      <AlertDialogHeader>
        <AlertDialogMedia className={pending?.destructive ? 'destructive' : ''}>
          {pending?.destructive ? <AlertTriangle /> : <HelpCircle />}
        </AlertDialogMedia>
        <AlertDialogTitle>{pending?.title}</AlertDialogTitle>
        <AlertDialogDescription>{pending?.description}</AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel onClick={() => settle(false)}>
          {pending?.cancelLabel ?? 'Hayır'}
        </AlertDialogCancel>
        <AlertDialogAction
          variant={pending?.destructive ? 'destructive' : 'default'}
          onClick={() => settle(true)}
        >
          {pending?.confirmLabel ?? 'Evet'}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;

  return { confirm, confirmationDialog };
}

type TextPromptOptions = ConfirmationOptions & {
  label: string;
  placeholder?: string;
  minimumLength?: number;
};

type PendingTextPrompt = TextPromptOptions & {
  resolve: (value: string | null) => void;
};

export function useTextPromptDialog() {
  const [pending, setPending] = useState<PendingTextPrompt | null>(null);
  const [value, setValue] = useState('');
  const pendingRef = useRef<PendingTextPrompt | null>(null);
  const settle = useCallback((accepted: boolean) => {
    const current = pendingRef.current;
    pendingRef.current = null;
    setPending(null);
    current?.resolve(accepted ? value.trim() : null);
  }, [value]);
  const ask = useCallback((options: TextPromptOptions) =>
    new Promise<string | null>((resolve) => {
      pendingRef.current?.resolve(null);
      const next = { ...options, resolve };
      pendingRef.current = next;
      setValue('');
      setPending(next);
    }), []);
  const minimumLength = pending?.minimumLength ?? 3;
  const promptDialog = <AlertDialog
    open={Boolean(pending)}
    onOpenChange={(open) => { if (!open && pending) settle(false); }}
  >
    <AlertDialogContent size="default" className="confirmation-dialog-content">
      <AlertDialogHeader>
        <AlertDialogMedia className={pending?.destructive ? 'destructive' : ''}><AlertTriangle /></AlertDialogMedia>
        <AlertDialogTitle>{pending?.title}</AlertDialogTitle>
        <AlertDialogDescription>{pending?.description}</AlertDialogDescription>
      </AlertDialogHeader>
      <label className="confirmation-dialog-input">
        <span>{pending?.label}</span>
        <textarea
          autoFocus
          value={value}
          placeholder={pending?.placeholder}
          onChange={(event) => setValue(event.target.value)}
          maxLength={500}
        />
      </label>
      <AlertDialogFooter>
        <AlertDialogCancel onClick={() => settle(false)}>{pending?.cancelLabel ?? 'Hayır'}</AlertDialogCancel>
        <AlertDialogAction
          variant={pending?.destructive ? 'destructive' : 'default'}
          disabled={value.trim().length < minimumLength}
          onClick={() => settle(true)}
        >{pending?.confirmLabel ?? 'Evet'}</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
  return { ask, promptDialog };
}
