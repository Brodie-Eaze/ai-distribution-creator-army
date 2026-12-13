import { Pressable, View } from 'react-native';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Text } from '@/components/ui/text';
import { ago } from '../lib/format';
import type { Notification } from '../lib/types';
import { cn } from '../lib/utils';
import { Icon, type IconName } from '../ui';

export type Folded = Notification & { count: number };

// Short, scannable copy per kind. The server text stays the fallback.
function copy(n: Folded): { symbol: IconName; title: string; sub: string; money?: boolean } {
  switch (n.key) {
    case 'registration':
      return { symbol: 'person.fill', title: n.count > 1 ? `${n.count} new sign-ups` : 'New sign-up', sub: '' };
    case 'sale':
    case 'sale_made':
      return { symbol: 'dollarsign', title: 'New sale', sub: '', money: true };
    case 'payout_sent':
      return { symbol: 'arrow.down', title: 'Payout sent', sub: n.body, money: true };
    case 'content':
      return { symbol: 'photo', title: n.count > 1 ? `${n.count} new creatives` : 'New creative', sub: n.count > 1 ? '' : n.title };
    case 'new_campaign':
      return { symbol: 'megaphone.fill', title: 'New campaign', sub: n.body };
    case 'announcement':
      return { symbol: 'megaphone.fill', title: 'From the team', sub: n.title };
    case 'new_device':
      return { symbol: 'lock.fill', title: 'New sign-in', sub: '' };
    default:
      return { symbol: 'bell.fill', title: n.title, sub: n.body };
  }
}

export function ActivityRow({ n, unread, onPress }: { n: Folded; unread: boolean; onPress: () => void }) {
  const c = copy(n);
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${c.title}. ${c.sub}`} className="-mx-4 flex-row items-center gap-3 px-4 py-2.5 active:bg-accent">
      <Avatar alt="" className="size-10">
        <AvatarFallback className={cn(c.money ? 'bg-primary' : 'bg-secondary')}>
          <Icon name={c.symbol} size={17} color={c.money ? '#0a0a0a' : '#fafafa'} />
        </AvatarFallback>
      </Avatar>
      <Text className="flex-1 text-[15px] leading-5" numberOfLines={2}>
        <Text className="text-[15px] font-semibold">{c.title}</Text>
        {c.sub ? ` ${c.sub}` : ''}
        <Text className="text-[15px] text-muted-foreground">{'  '}{ago(n.created_at)}</Text>
      </Text>
      <View className={cn('size-2 rounded-full', unread ? 'bg-[#ff3d77]' : 'bg-transparent')} />
    </Pressable>
  );
}
