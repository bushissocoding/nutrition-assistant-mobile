import { useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import AppIcon from '../../shared/components/AppIcon';
import { colors } from '../../theme/tokens';

const {
  computeCircleAvatarLayout,
  computeHeuristicFoodCrop,
  normalizeImageCrop,
} = require('../../../../shared/domain/food-image-crop.cjs');

const VALID_HTTP_URL = /^https?:\/\//i;

export default function FoodCircleAvatar({
  imageUrl,
  imageCrop,
  size,
  fallbackIcon = 'utensils',
  iconSize = Math.round(size * 0.42),
  style,
  testID,
  accessible,
  accessibilityLabel,
  accessibilityElementsHidden,
  importantForAccessibility,
}) {
  const [failedUrl, setFailedUrl] = useState(null);
  const [measuredDims, setMeasuredDims] = useState(null);

  const canRenderImage = typeof imageUrl === 'string'
    && VALID_HTTP_URL.test(imageUrl)
    && failedUrl !== imageUrl;
  const normalizedCrop = normalizeImageCrop(imageCrop);
  const effectiveCrop = normalizedCrop
    || (measuredDims?.url === imageUrl
      ? computeHeuristicFoodCrop(measuredDims.width, measuredDims.height)
      : computeHeuristicFoodCrop(668, 536));
  const layout = computeCircleAvatarLayout(size, effectiveCrop);

  return (
    <View
      testID={testID}
      accessible={accessible}
      accessibilityLabel={accessibilityLabel}
      accessibilityElementsHidden={accessibilityElementsHidden}
      importantForAccessibility={importantForAccessibility}
      collapsable={false}
      style={[
        styles.frame,
        style,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: canRenderImage ? '#FFFFFF' : colors.canvas,
        },
      ]}
    >
      <View
        testID={testID ? `${testID}-clip` : undefined}
        collapsable={false}
        style={[
          styles.clip,
          {
            width: size,
            height: size,
            borderRadius: size / 2,
          },
        ]}
      >
        {canRenderImage ? (
          <View
            testID={testID ? `${testID}-mask` : undefined}
            style={[
              styles.mask,
              {
                left: layout.maskLeft,
                top: layout.maskTop,
                width: layout.maskWidth,
                height: layout.maskHeight,
              },
            ]}
          >
            <Image
              testID={testID ? `${testID}-image` : undefined}
              source={{ uri: imageUrl }}
              resizeMode="stretch"
              onLoad={event => {
                if (normalizedCrop) return;
                const src = event?.nativeEvent?.source;
                if (src && Number.isFinite(src.width) && src.width > 0 && Number.isFinite(src.height) && src.height > 0) {
                  setMeasuredDims({ url: imageUrl, width: src.width, height: src.height });
                }
              }}
              onError={() => setFailedUrl(imageUrl)}
              style={[
                styles.image,
                {
                  left: layout.imageLeft,
                  top: layout.imageTop,
                  width: layout.imageWidth,
                  height: layout.imageHeight,
                },
              ]}
            />
          </View>
        ) : (
          <AppIcon name={fallbackIcon} size={iconSize} color={colors.primary} />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  clip: {
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mask: {
    position: 'absolute',
    overflow: 'hidden',
  },
  image: {
    position: 'absolute',
  },
});
