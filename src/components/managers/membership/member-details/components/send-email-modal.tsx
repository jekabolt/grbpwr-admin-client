import { useState } from 'react';
import { errorSentence, isRefusal } from 'components/shared/notify-failure';
import { ConfirmationModal, CalloutBox, Input, Text, Textarea } from 'ui';
import { useSendMemberEmail } from '../../utils/hooks';

interface SendEmailModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userId: number;
  /** Fired after the dialog closes on a sent email: the caller shows the receipt. */
  onSent?: () => void;
}

export function SendEmailModal({ open, onOpenChange, onSent, userId }: SendEmailModalProps) {
  const sendEmail = useSendMemberEmail();
  // The server's refusal stands in the dialog until the next attempt.
  const [refusal, setRefusal] = useState<string | null>(null);
  const [heading, setHeading] = useState('');
  const [body, setBody] = useState('');
  const [ctaLabel, setCtaLabel] = useState('');
  const [ctaUrl, setCtaUrl] = useState('');

  const canSend = heading.trim().length > 0 && body.trim().length > 0;

  const handleSend = () => {
    if (!canSend) return;
    setRefusal(null);
    sendEmail.mutate(
      { userId, heading, body, ctaLabel: ctaLabel || undefined, ctaUrl: ctaUrl || undefined },
      {
        onSuccess: () => {
          setHeading('');
          setBody('');
          setCtaLabel('');
          setCtaUrl('');
          onOpenChange(false);
          onSent?.();
        },
        onError: (e) => isRefusal(e) && setRefusal(errorSentence(e, 'not sent')),
      },
    );
  };

  return (
    <ConfirmationModal
      open={open}
      onOpenChange={onOpenChange}
      title='send custom email'
      description='Send a custom email to this member'
      onConfirm={handleSend}
      confirmLabel='send'
      confirmDisabled={!canSend}
      confirmLoading={sendEmail.isPending}
      closeOnConfirm={false}
      preventOutsideDismiss={!!(heading || body || ctaLabel || ctaUrl)}
    >
      <div className='flex flex-col gap-2.5'>
        <div className='flex flex-col gap-1'>
          <Input
            name='heading'
            type='text'
            value={heading}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setHeading(e.target.value)}
            placeholder='heading *'
            aria-label='heading *'
            title='heading *'
          />
        </div>

        <div className='flex flex-col gap-1'>
          <Textarea
            name='body'
            autoGrow={false}
            value={body}
            onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setBody(e.target.value)}
            rows={5}
            placeholder='body *'
            aria-label='body *'
            title='body *'
          />
        </div>

        <div className='grid gap-2.5 sm:grid-cols-2'>
          <div className='flex flex-col gap-1 flex-1'>
            <Input
              name='ctaLabel'
              type='text'
              value={ctaLabel}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCtaLabel(e.target.value)}
              placeholder='cta label'
              aria-label='cta label'
              title='cta label'
            />
          </div>
          <div className='flex flex-col gap-1 flex-1'>
            <Input
              name='ctaUrl'
              type='text'
              value={ctaUrl}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCtaUrl(e.target.value)}
              placeholder='cta url'
              aria-label='cta url'
              title='cta url'
            />
          </div>
        </div>

        {refusal && (
          <CalloutBox tone='error'>
            <Text size='micro' component='span' role='alert'>
              <b>not sent</b> · {refusal}
            </Text>
          </CalloutBox>
        )}
      </div>
    </ConfirmationModal>
  );
}
