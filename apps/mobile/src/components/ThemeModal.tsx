import React from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SONATA_THEMES, type SonataTheme, type ThemeId } from '../themes';

interface ThemeModalProps {
  visible: boolean;
  currentTheme: SonataTheme;
  onClose: () => void;
  onSelectTheme: (themeId: ThemeId) => void;
}

export function ThemeModal({
  visible,
  currentTheme,
  onClose,
  onSelectTheme,
}: ThemeModalProps) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <Pressable
        style={[styles.backdrop, { backgroundColor: currentTheme.overlay }]}
        onPress={onClose}
      >
        <Pressable
          style={[
            styles.card,
            {
              backgroundColor: currentTheme.surface,
              borderColor: currentTheme.border,
            },
          ]}
          onPress={(e) => e.stopPropagation()}
        >
          <View style={styles.header}>
            <Ionicons
              name="color-palette-outline"
              size={20}
              color={currentTheme.accent}
            />
            <Text style={[styles.title, { color: currentTheme.text }]}>
              Tema Sonata
            </Text>
          </View>

          <ScrollView>
            {SONATA_THEMES.map((item) => {
              const selected = item.id === currentTheme.id;
              return (
                <TouchableOpacity
                  key={item.id}
                  style={[
                    styles.row,
                    {
                      backgroundColor: selected
                        ? currentTheme.accentSoft
                        : 'transparent',
                      borderColor: selected
                        ? currentTheme.accentBorder
                        : currentTheme.border,
                    },
                  ]}
                  onPress={() => {
                    onSelectTheme(item.id);
                    onClose();
                  }}
                >
                  <View style={styles.swatchWrap}>
                    <View
                      style={[
                        styles.swatchBg,
                        {
                          backgroundColor: item.bg,
                          borderColor: item.border,
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.swatchAccent,
                          { backgroundColor: item.accent },
                        ]}
                      />
                    </View>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.name, { color: currentTheme.text }]}>
                      {item.name}
                    </Text>
                    <Text
                      style={[styles.sub, { color: currentTheme.textMuted }]}
                    >
                      {item.subtitle}
                    </Text>
                  </View>
                  {selected && (
                    <Ionicons
                      name="checkmark-circle"
                      size={22}
                      color={currentTheme.accent}
                    />
                  )}
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  card: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 18,
    maxHeight: '80%',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 14,
  },
  title: {
    fontSize: 17,
    fontWeight: '800',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 8,
  },
  swatchWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchBg: {
    width: 38,
    height: 38,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchAccent: {
    width: 18,
    height: 18,
    borderRadius: 9,
  },
  name: {
    fontSize: 14,
    fontWeight: '700',
  },
  sub: {
    fontSize: 12,
    marginTop: 2,
  },
});
