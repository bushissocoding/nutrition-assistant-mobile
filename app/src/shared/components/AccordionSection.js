import { StyleSheet, TouchableOpacity, View } from 'react-native';
import Text from './ScalableText';
import AppIcon from './AppIcon';
import { colors } from '../../theme/tokens';

export default function AccordionSection({
  sectionKey,
  title,
  expanded,
  onToggle,
  headerRight = null,
  summary = null,
  style,
  children,
}) {
  return (
    <View style={[styles.section, style]}>
      <TouchableOpacity
        testID={`accordion-toggle-${sectionKey}`}
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityState={{ expanded }}
        style={styles.accordionHeader}
        onPress={onToggle}
      >
        <Text style={styles.accordionTitle}>{title}</Text>
        <AppIcon
          testID={`accordion-icon-${sectionKey}`}
          name={expanded ? 'chevron-up' : 'chevron-down'}
          size={20}
          color={colors.primaryDark}
        />
      </TouchableOpacity>
      {headerRight}
      {summary}
      {expanded && <View style={styles.accordionBody}>{children}</View>}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    padding: 14,
    marginTop: 10,
  },
  accordionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 32,
  },
  accordionTitle: {
    flex: 1,
    color: colors.text,
    fontSize: 16,
    fontWeight: '800',
    paddingRight: 8,
  },
  accordionBody: {
    marginTop: 12,
  },
});
