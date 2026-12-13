import { StyleSheet, View } from 'react-native';
import { bareLink } from '../lib/format';
import { colors, ContentMenu, IconButton, T, useCopy } from '../ui';

export function LinkRow({ url }: { url: string }) {
  const copy = useCopy();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 56, marginRight: -10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.hairline }}>
      <View style={{ flex: 1 }}>
        <ContentMenu href={url} text={url} label={bareLink(url)}>
          <T v="callout" numberOfLines={1} ellipsizeMode="middle" style={{ paddingVertical: 14 }}>
            {bareLink(url)}
          </T>
        </ContentMenu>
      </View>
      <IconButton name="doc.on.doc" label="Copy link" onPress={() => copy(url)} />
    </View>
  );
}
