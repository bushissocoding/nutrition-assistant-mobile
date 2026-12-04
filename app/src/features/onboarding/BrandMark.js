import { StyleSheet, View } from 'react-native';

export default function BrandMark({ size = 150, color = '#245CFF', cutout = '#FFFFFF' }) {
  return <View
    accessibilityLabel="Biểu tượng CLINICARE"
    accessibilityRole="image"
    style={[styles.mark, { width: size, height: size }]}
  >
    <View style={[styles.vertical, { width: size * 0.34, height: size, borderRadius: size * 0.15, backgroundColor: color }]} />
    <View style={[styles.horizontal, { width: size, height: size * 0.34, borderRadius: size * 0.15, backgroundColor: color }]} />
    {[0.16, 0.5, 0.84].map((center, index) => <View
      key={center}
      testID={`brand-ribbon-${index + 1}`}
      style={[styles.ribbon, {
        left: size * (center - 0.03),
        width: size * 0.06,
        height: size * 0.52,
        borderRadius: size * 0.03,
        backgroundColor: cutout,
      }]}
    />)}
  </View>;
}

const styles = StyleSheet.create({
  mark: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  vertical: { position: 'absolute' },
  horizontal: { position: 'absolute' },
  ribbon: { position: 'absolute', top: '24%', transform: [{ rotate: '-43deg' }] },
});
