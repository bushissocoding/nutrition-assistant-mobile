import { Lucide } from '@react-native-vector-icons/lucide';
import { colors } from '../../theme/tokens';

export default function AppIcon({ name, size = 20, color = colors.primary, style, testID }) {
  return <Lucide
    accessible={false}
    accessibilityElementsHidden
    importantForAccessibility="no-hide-descendants"
    name={name}
    size={size}
    color={color}
    style={style}
    testID={testID}
  />;
}
