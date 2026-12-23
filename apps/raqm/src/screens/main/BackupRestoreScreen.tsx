import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, Alert, Platform } from 'react-native';
import { Colors, Spacing } from '../../theme';
import { MainStackScreenProps } from '../../navigation/types';
import { KeyboardAwareScrollView } from '../../components/KeyboardAwareScrollView';
import { exportBackup, pickBackup, readBackup, restoreBackup, type PickedBackup } from '../../services/backup';
import { MIN_PASSPHRASE_LENGTH, type BackupPayload } from '../../services/backup/codec';
import { cn } from '../../utils/cn';
import { AutoBackupSection } from '../../components/AutoBackupSection';

const INPUT_CLASS = 'font-inter text-body-standard text-on-surface bg-bg-surface rounded-lg border border-border-subtle px-md py-3 mb-sm';

const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Unknown error');

function PrimaryButton({ label, disabled, onPress }: { label: string; disabled: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity
      className={cn('bg-primary rounded-lg py-[10px] items-center', disabled && 'opacity-40')}
      disabled={disabled}
      onPress={onPress}
    >
      <Text className="font-inter-medium text-body-standard text-on-primary">{label}</Text>
    </TouchableOpacity>
  );
}

export function BackupRestoreScreen({ navigation }: MainStackScreenProps<'BackupRestore'>) {
  const [passphrase, setPassphrase] = useState('');
  const [repeat, setRepeat] = useState('');
  const [locked, setLocked] = useState<PickedBackup | null>(null);
  const [unlockPassphrase, setUnlockPassphrase] = useState('');
  const [working, setWorking] = useState<'export' | 'read' | 'restore' | null>(null);
  const busyRef = useRef(false);
  const unlockRef = useRef<TextInput>(null);

  useEffect(() => {
    if (!locked) return;
    const t = setTimeout(() => unlockRef.current?.focus(), 80);
    return () => clearTimeout(t);
  }, [locked]);

  const run = async (kind: 'export' | 'read' | 'restore', failureTitle: string, task: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setWorking(kind);
    try {
      await task();
    } catch (e) {
      Alert.alert(failureTitle, errorText(e));
    } finally {
      busyRef.current = false;
      setWorking(null);
    }
  };

  const handleExport = () => {
    if (passphrase && passphrase.length < MIN_PASSPHRASE_LENGTH) {
      Alert.alert('Passphrase too short', `Use at least ${MIN_PASSPHRASE_LENGTH} characters, or leave it empty.`);
      return;
    }
    if (passphrase !== repeat) {
      Alert.alert('Passphrases do not match', 'Type the same passphrase in both fields.');
      return;
    }
    void run('export', 'Backup failed', async () => {
      await exportBackup(passphrase || null);
      setPassphrase('');
      setRepeat('');
    });
  };

  const applyRestore = (payload: BackupPayload) =>
    void run('restore', 'Restore failed', async () => {
      const stale = await restoreBackup(payload);
      setLocked(null);
      setUnlockPassphrase('');
      Alert.alert(
        'Restore complete',
        stale.length === 0
          ? 'Your data has been restored.'
          : `Your data was restored, but these could not be updated: ${stale.join(', ')}. Restart Raqm.`,
      );
    });

  const confirmRestore = (payload: BackupPayload) => {
    const count = payload.tables.transactions.filter((t) => t.deleted_at == null).length;
    Alert.alert(
      'Replace all data?',
      `Backup from ${new Date(payload.createdAt).toLocaleString()} with ${count} transaction${count === 1 ? '' : 's'}. ` +
        'Everything currently in Raqm will be replaced. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Replace', style: 'destructive', onPress: () => applyRestore(payload) },
      ],
    );
  };

  const handlePick = () =>
    void run('read', 'Cannot restore this file', async () => {
      const picked = await pickBackup();
      if (!picked) return;
      setUnlockPassphrase('');
      if (picked.encrypted) {
        setLocked(picked);
        return;
      }
      setLocked(null);
      confirmRestore(await readBackup(picked, null));
    });

  const handleUnlock = () => {
    if (!locked) return;
    void run('read', 'Cannot restore this file', async () => {
      confirmRestore(await readBackup(locked, unlockPassphrase));
    });
  };

  return (
    <View className="flex-1 bg-background">
      <KeyboardAwareScrollView
        enableOnAndroid
        extraScrollHeight={Spacing.lg}
        keyboardShouldPersistTaps="handled"
        contentContainerClassName="p-container-margin pt-sm pb-[40px]"
        showsVerticalScrollIndicator={false}
      >
        <TouchableOpacity onPress={() => navigation.goBack()} className="mb-md">
          <Text className="font-inter text-body-md text-primary">← Back</Text>
        </TouchableOpacity>
        <Text className="font-inter-bold text-headline-sm text-on-surface mb-lg">Backup & Restore</Text>

        <Text className="font-inter-semibold text-section-header text-ink-label uppercase tracking-widest mb-xs">Back up</Text>
        <Text className="font-inter text-supporting-text text-on-surface-variant mb-sm">
          Saves all your data and settings to one file. Add a passphrase to encrypt it — without one, anyone
          with the file can read your transactions and bank messages. A forgotten passphrase cannot be recovered.
        </Text>
        <TextInput
          className={INPUT_CLASS}
          placeholder="Passphrase (optional)"
          placeholderTextColor={Colors.inkLabel}
          secureTextEntry
          autoCapitalize="none"
          value={passphrase}
          onChangeText={setPassphrase}
        />
        {passphrase.length > 0 && (
          <TextInput
            className={INPUT_CLASS}
            placeholder="Repeat passphrase"
            placeholderTextColor={Colors.inkLabel}
            secureTextEntry
            autoCapitalize="none"
            value={repeat}
            onChangeText={setRepeat}
          />
        )}
        <PrimaryButton
          label={working === 'export' ? 'Preparing backup…' : 'Create backup'}
          disabled={working !== null}
          onPress={handleExport}
        />

        {Platform.OS === 'android' && <AutoBackupSection />}

        <Text className="font-inter-semibold text-section-header text-ink-label uppercase tracking-widest mt-xl mb-xs">Restore</Text>
        <Text className="font-inter text-supporting-text text-on-surface-variant mb-sm">
          Pick a Raqm backup file. It replaces everything currently in the app.
        </Text>
        <PrimaryButton
          label={working === 'restore' ? 'Restoring…' : working === 'read' ? 'Reading file…' : 'Choose backup file'}
          disabled={working !== null}
          onPress={handlePick}
        />
        {locked && (
          <View className="mt-md">
            <Text className="font-inter text-annotation text-ink-label mb-xs">{locked.name} is encrypted.</Text>
            <TextInput
              ref={unlockRef}
              className={INPUT_CLASS}
              placeholder="Backup passphrase"
              placeholderTextColor={Colors.inkLabel}
              secureTextEntry
              autoCapitalize="none"
              value={unlockPassphrase}
              onChangeText={setUnlockPassphrase}
            />
            <PrimaryButton label="Unlock backup" disabled={working !== null || !unlockPassphrase} onPress={handleUnlock} />
          </View>
        )}
      </KeyboardAwareScrollView>
    </View>
  );
}
