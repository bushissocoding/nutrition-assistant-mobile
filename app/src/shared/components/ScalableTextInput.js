import { TextInput as NativeTextInput } from 'react-native';
import { useTypography } from './TypographyContext';
import { scaleTextStyle } from './ScalableText';

export default function ScalableTextInput({ style, ...props }) {
  const { elderlyMode } = useTypography();
  return <NativeTextInput {...props} style={scaleTextStyle(style, elderlyMode)} />;
}
