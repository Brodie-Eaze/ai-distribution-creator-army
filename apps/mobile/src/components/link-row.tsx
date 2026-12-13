import { View } from 'react-native';
import { shortLink } from '../lib/format';
import { ContentMenu, IconButton, T, useCopy } from '../ui';

export function LinkRow({ url }: { url: string }) {
  const copy = useCopy();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 50, paddingLeft: 16, paddingRight: 6 }}>
      <View style={{ flex: 1 }}>
        <ContentMenu href={url} text={url} label={shortLink(url)}>
          <T numberOfLines={1} ellipsizeMode="middle" style={{ paddingVertical: 12 }}>
            {shortLink(url)}
          </T>
        </ContentMenu>
      </View>
      <IconButton name="doc.on.doc" label="Copy link" onPress={() => copy(url)} />
    </View>
  );
}
