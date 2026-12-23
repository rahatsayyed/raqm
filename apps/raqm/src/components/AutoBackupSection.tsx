import React, { useCallback, useRef, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, Alert } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Colors } from '../theme';
import {
  disableAutoBackup, enableAutoBackup, folderLabel, getAutoBackup, pickBackupFolder, runAutoBackup, type AutoBackup,
} from '../services/backup/auto';
import { MIN_PASSPHRASE_LENGTH } from '../services/backup/codec';
import { KEEP_BACKUPS } from '../services/backup/rotation';
import { cn } from '../utils/cn';

const INPUT = 'font-inter text-body-standard text-on-surface bg-bg-surface rounded-lg border border-border-subtle px-md py-3 mb-sm';

function Button({ label, onPress, muted, disabled }: { label: string; onPress: () => void; muted?: boolean; disabled: boolean }) {
  return (
    <TouchableOpacity
      className={cn('flex-1 rounded-lg py-[10px] items-center', muted ? 'bg-surface-variant' : 'bg-primary', disabled && 'opacity-40')}
      disabled={disabled}
      onPress={onPress}
    >
      <Text className={cn('font-inter-medium text-body-standard', muted ? 'text-on-surface' : 'text-on-primary')}>{label}</Text>
    </TouchableOpacity>
  );
}

export function AutoBackupSection() {
  const [config, setConfig] = useState<AutoBackup | null>(null);
  const [broken, setBroken] = useState(false);
  const [folder, setFolder] = useState<string | null>(null);
  const [everyDays, setEveryDays] = useState(1);
  const [passphrase, setPassphrase] = useState('');
  const [repeat, setRepeat] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const reload = useCallback(
    () => getAutoBackup().then((c) => { setConfig(c); setBroken(false); }).catch(() => setBroken(true)),
    [],
  );
  useFocusEffect(useCallback(() => { reload(); }, [reload]));

  const run = async (op: () => Promise<unknown>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await op();
    } catch (e) {
      Alert.alert('Automatic backup failed', e instanceof Error ? e.message : String(e));
    } finally {
      await reload();
      busyRef.current = false;
      setBusy(false);
    }
  };

  const turnOn = () => {
    if (!folder) return Alert.alert('Choose a folder first');
    if (passphrase && passphrase.length < MIN_PASSPHRASE_LENGTH) {
      return Alert.alert('Passphrase too short', `Use at least ${MIN_PASSPHRASE_LENGTH} characters.`);
    }
    if (passphrase !== repeat) return Alert.alert('Passphrases do not match', 'Type the same passphrase in both fields.');
    const start = () => run(async () => {
      await enableAutoBackup(folder, everyDays, passphrase || null);
      setPassphrase('');
      setRepeat('');
      setFolder(null);
    });
    if (passphrase) return start();
    Alert.alert(
      'Save without encryption?',
      'Anyone who can open the folder will be able to read your transactions and bank messages.',
      [{ text: 'Cancel', style: 'cancel' }, { text: 'Save unencrypted', style: 'destructive', onPress: start }],
    );
  };

  return (
    <View className="mt-xl">
      <Text className="font-inter-semibold text-section-header text-ink-label uppercase tracking-widest mb-xs">Automatic backup</Text>
      <Text className="font-inter text-supporting-text text-on-surface-variant mb-sm">
        Keeps the last {KEEP_BACKUPS} backups in a folder you choose. A due backup runs when you open Raqm.
      </Text>
      {broken ? (
        <>
          <Text className="font-inter text-body-sm text-error mb-sm">
            The saved setup can no longer be read, so nothing is being backed up. Turn it off and set it up again.
          </Text>
          <View className="flex-row">
            <Button label="Turn off" muted disabled={busy} onPress={() => run(disableAutoBackup)} />
          </View>
        </>
      ) : config ? (
        <>
          <Text className="font-inter text-body-sm text-on-surface">
            {config.everyDays === 1 ? 'Daily' : 'Weekly'} to {folderLabel(config.folderUri)} · {config.secret ? 'Encrypted with your passphrase' : 'NOT encrypted'}
          </Text>
          <Text className="font-inter text-annotation text-ink-label mb-sm">
            {config.lastSuccessAt ? `Last backup ${new Date(config.lastSuccessAt).toLocaleString()}` : 'No backup made yet'}
          </Text>
          {config.lastError && <Text className="font-inter text-annotation text-error mb-sm">Last attempt failed: {config.lastError}</Text>}
          <View className="flex-row gap-sm">
            <Button label={busy ? 'Working…' : 'Back up now'} disabled={busy} onPress={() => run(runAutoBackup)} />
            <Button label="Turn off" muted disabled={busy} onPress={() => run(disableAutoBackup)} />
          </View>
        </>
      ) : (
        <>
          <View className="flex-row gap-sm mb-sm">
            <Button label={folder ? folderLabel(folder) : 'Choose folder'} muted disabled={busy} onPress={() => pickBackupFolder().then((uri) => uri && setFolder(uri))} />
            <Button label="Daily" muted={everyDays !== 1} disabled={busy} onPress={() => setEveryDays(1)} />
            <Button label="Weekly" muted={everyDays !== 7} disabled={busy} onPress={() => setEveryDays(7)} />
          </View>
          <TextInput className={INPUT} placeholder="Passphrase (empty = unencrypted)" placeholderTextColor={Colors.inkLabel} secureTextEntry autoCapitalize="none" value={passphrase} onChangeText={setPassphrase} />
          {passphrase.length > 0 && (
            <TextInput className={INPUT} placeholder="Repeat passphrase" placeholderTextColor={Colors.inkLabel} secureTextEntry autoCapitalize="none" value={repeat} onChangeText={setRepeat} />
          )}
          <View className="flex-row">
            <Button label={busy ? 'Setting up…' : 'Turn on'} disabled={busy} onPress={turnOn} />
          </View>
        </>
      )}
    </View>
  );
}
