import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ToastAndroid } from 'react-native';
import { Colors, Spacing } from '../../theme';
import { KeyboardAwareScrollView } from '../../components/KeyboardAwareScrollView';
import { MainStackScreenProps } from '../../navigation/types';
import { pickContact } from '../../utils/contacts';
import {
  getSplitCircles,
  addSplitCircleWithMembers,
  renameSplitCircle,
  deleteSplitCircle,
  getSplitCircleMembers,
  addSplitCircleMember,
  deleteSplitCircleMember,
} from '../../db/database';
import type { SplitCircle, SplitCircleMember } from '../../db/database';

type CreateStep = 'closed' | 'pick-members' | 'name';

// Same person, regardless of source (contacts / manual): match by phone number
// when both have one, else fall back to a case-insensitive name match.
// (Duplicated from SplitCreateScreen.tsx's isSameParticipant — two lines, not worth extracting.)
function isSameParticipant(a: { name: string; phoneNumber: string | null }, b: { name: string; phoneNumber: string | null }): boolean {
  if (a.phoneNumber && b.phoneNumber) return a.phoneNumber === b.phoneNumber;
  return a.name.trim().toLowerCase() === b.name.trim().toLowerCase();
}

function CircleRow({
  circle,
  onDelete,
  onRenamed,
  deletingThis,
  onUseCircle,
}: {
  circle: SplitCircle;
  onDelete: (id: number) => void;
  onRenamed: () => void;
  deletingThis: boolean;
  // Present only when this screen was opened with returnTo: 'SplitCreate'.
  onUseCircle?: (circleId: number) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [members, setMembers] = useState<SplitCircleMember[]>([]);
  const [adding, setAdding] = useState(false);
  const [manualName, setManualName] = useState('');
  const [removingMemberId, setRemovingMemberId] = useState<number | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState(circle.name);
  const [savingRename, setSavingRename] = useState(false);
  const renameRef = useRef<TextInput>(null);

  const loadMembers = useCallback(() => {
    getSplitCircleMembers(circle.id).then(setMembers);
  }, [circle.id]);

  useEffect(() => {
    if (expanded) loadMembers();
  }, [expanded, loadMembers]);

  const removeMember = async (memberId: number) => {
    if (removingMemberId !== null) return;
    setRemovingMemberId(memberId);
    try {
      await deleteSplitCircleMember(memberId);
      loadMembers();
    } finally {
      setRemovingMemberId(null);
    }
  };

  const startRename = () => {
    setRenameValue(circle.name);
    setRenaming(true);
    setTimeout(() => renameRef.current?.focus(), 80);
  };

  const saveRename = async () => {
    const name = renameValue.trim();
    if (!name || savingRename) return;
    setSavingRename(true);
    try {
      await renameSplitCircle(circle.id, name);
      setRenaming(false);
      onRenamed();
    } finally {
      setSavingRename(false);
    }
  };


  const addFromContacts = async () => {
    if (adding) return;
    setAdding(true);
    try {
      const picked = await pickContact();
      if (!picked) return;
      await addSplitCircleMember(circle.id, picked.name, picked.phoneNumber);
      loadMembers();
    } finally {
      setAdding(false);
    }
  };

  const addManual = async () => {
    const name = manualName.trim();
    if (!name || adding) return;
    setAdding(true);
    try {
      await addSplitCircleMember(circle.id, name, null);
      setManualName('');
      loadMembers();
    } finally {
      setAdding(false);
    }
  };

  return (
    <View className="bg-brand-surface rounded-xl border border-brand-line px-md py-md mb-sm">
      {onUseCircle && (
        <TouchableOpacity className="pb-sm" onPress={() => onUseCircle(circle.id)}>
          <Text className="font-inter-medium text-body-sm text-brand-green">Use this circle</Text>
        </TouchableOpacity>
      )}
      {renaming ? (
        <View className="flex-row items-center">
          <TextInput
            ref={renameRef}
            className="flex-1 font-inter text-body-md text-brand-ink bg-brand-sunken rounded-lg border border-brand-line px-sm py-[6px]"
            placeholderTextColor={Colors.brandSubtle}
            value={renameValue}
            onChangeText={setRenameValue}
          />
          <TouchableOpacity className="ml-sm" onPress={saveRename} disabled={savingRename}>
            <Text className="font-inter-medium text-body-sm text-brand-green">Save</Text>
          </TouchableOpacity>
          <TouchableOpacity className="ml-sm" onPress={() => setRenaming(false)} disabled={savingRename}>
            <Text className="font-inter text-body-sm text-brand-muted">Cancel</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View className="flex-row items-center justify-between">
          <TouchableOpacity className="flex-1" onPress={() => setExpanded((v) => !v)}>
            <Text className="font-inter-medium text-body-md text-brand-ink">{circle.name}</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={startRename}>
            <Text className="font-inter text-body-sm text-brand-green">Rename</Text>
          </TouchableOpacity>
          <TouchableOpacity className="ml-md" onPress={() => onDelete(circle.id)} disabled={deletingThis}>
            <Text className="font-inter text-body-sm text-brand-error">Delete</Text>
          </TouchableOpacity>
        </View>
      )}

      {expanded && (
        <View className="mt-sm">
          {members.map((m) => (
            <View key={m.id} className="flex-row items-center justify-between py-[6px]">
              <Text className="font-inter text-body-sm text-brand-muted">
                {m.name}{m.phoneNumber ? ` · ${m.phoneNumber}` : ''}
              </Text>
              <TouchableOpacity onPress={() => removeMember(m.id)} disabled={removingMemberId !== null}>
                <Text className="font-inter text-body-sm text-brand-error">Remove</Text>
              </TouchableOpacity>
            </View>
          ))}

          <TouchableOpacity className="mt-sm py-[8px]" onPress={addFromContacts} disabled={adding}>
            <Text className="font-inter text-body-sm text-brand-green">+ Add from contacts</Text>
          </TouchableOpacity>

          <View className="flex-row items-center mt-sm">
            <TextInput
              className="flex-1 font-inter text-body-sm text-brand-ink bg-brand-sunken rounded-lg border border-brand-line px-sm py-[8px]"
              placeholder="Or type a name…"
              placeholderTextColor={Colors.brandSubtle}
              value={manualName}
              onChangeText={setManualName}
            />
            <TouchableOpacity className="ml-sm px-md py-[8px] bg-brand-green rounded-lg" onPress={addManual} disabled={adding}>
              <Text className="font-inter-medium text-body-sm text-white">Add</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}
    </View>
  );
}

export function SplitCirclesScreen({ route, navigation }: MainStackScreenProps<'SplitCircles'>) {
  const returnTo = route.params?.returnTo;
  const [circles, setCircles] = useState<SplitCircle[]>([]);

  const [createStep, setCreateStep] = useState<CreateStep>('closed');
  const [draftMembers, setDraftMembers] = useState<{ name: string; phoneNumber: string | null }[]>([]);
  const [draftManualName, setDraftManualName] = useState('');
  const [draftCircleName, setDraftCircleName] = useState('');
  const [creatingCircle, setCreatingCircle] = useState(false);

  const load = useCallback(() => {
    getSplitCircles().then(setCircles);
  }, []);

  useEffect(load, [load]);

  const [deletingCircleId, setDeletingCircleId] = useState<number | null>(null);

  const removeCircle = async (id: number) => {
    if (deletingCircleId !== null) return;
    setDeletingCircleId(id);
    try {
      await deleteSplitCircle(id);
      load();
      ToastAndroid.show('Circle deleted', ToastAndroid.SHORT);
    } finally {
      setDeletingCircleId(null);
    }
  };

  if (createStep === 'pick-members') {
    return (
      <View className="flex-1 bg-brand-canvas">
        <View className="flex-row items-center justify-between px-container-margin pt-sm pb-md">
          <TouchableOpacity onPress={() => setCreateStep('closed')}>
            <Text className="font-inter text-body-md text-brand-green w-[70px]">✕ Cancel</Text>
          </TouchableOpacity>
          <Text className="font-inter-bold text-title-lg text-brand-ink">Add members</Text>
          <View className="w-[60px]" />
        </View>
        <KeyboardAwareScrollView contentContainerClassName="px-container-margin pb-[48px]" enableOnAndroid extraScrollHeight={Spacing.lg} keyboardShouldPersistTaps="handled">
          <TouchableOpacity
            className="py-[8px]"
            onPress={async () => {
              const picked = await pickContact();
              if (!picked) return;
              if (draftMembers.some((m) => isSameParticipant(m, picked))) {
                ToastAndroid.show(`${picked.name} is already added`, ToastAndroid.SHORT);
                return;
              }
              setDraftMembers((prev) => [...prev, picked]);
            }}
          >
            <Text className="font-inter text-body-sm text-brand-green">+ Add from contacts</Text>
          </TouchableOpacity>
          <View className="flex-row items-center mt-sm">
            <TextInput
              className="flex-1 font-inter text-body-sm text-brand-ink bg-brand-surface rounded-lg border border-brand-line px-sm py-[8px]"
              placeholder="Or type a name…"
              placeholderTextColor={Colors.brandSubtle}
              value={draftManualName}
              onChangeText={setDraftManualName}
            />
            <TouchableOpacity
              className="ml-sm px-md py-[8px] bg-brand-green rounded-lg"
              onPress={() => {
                const name = draftManualName.trim();
                if (!name) return;
                if (draftMembers.some((m) => isSameParticipant(m, { name, phoneNumber: null }))) {
                  ToastAndroid.show(`${name} is already added`, ToastAndroid.SHORT);
                  return;
                }
                setDraftMembers((prev) => [...prev, { name, phoneNumber: null }]);
                setDraftManualName('');
              }}
            >
              <Text className="font-inter-medium text-body-sm text-white">Add</Text>
            </TouchableOpacity>
          </View>

          {draftMembers.map((m, i) => (
            <View key={`${m.name}-${i}`} className="flex-row items-center justify-between py-[6px]">
              <Text className="font-inter text-body-sm text-brand-ink flex-1">{m.name}</Text>
              <TouchableOpacity onPress={() => setDraftMembers((prev) => prev.filter((_, idx) => idx !== i))}>
                <Text className="font-inter text-body-sm text-brand-error">✕</Text>
              </TouchableOpacity>
            </View>
          ))}

          <TouchableOpacity
            className={`mt-xl py-md items-center bg-brand-green rounded-xl ${draftMembers.length === 0 ? 'opacity-40' : ''}`}
            disabled={draftMembers.length === 0}
            onPress={() => setCreateStep('name')}
          >
            <Text className="font-inter-medium text-body-md text-white">Next</Text>
          </TouchableOpacity>
        </KeyboardAwareScrollView>
      </View>
    );
  }

  if (createStep === 'name') {
    return (
      <View className="flex-1 bg-brand-canvas">
        <View className="flex-row items-center justify-between px-container-margin pt-sm pb-md">
          <TouchableOpacity onPress={() => setCreateStep('pick-members')}>
            <Text className="font-inter text-body-md text-brand-green w-[70px]">‹ Back</Text>
          </TouchableOpacity>
          <Text className="font-inter-bold text-title-lg text-brand-ink">Name circle</Text>
          <View className="w-[60px]" />
        </View>
        <KeyboardAwareScrollView contentContainerClassName="px-container-margin pb-[48px]" enableOnAndroid extraScrollHeight={Spacing.lg} keyboardShouldPersistTaps="handled">
          <TextInput
            className="font-inter text-body-md text-brand-ink bg-brand-surface rounded-xl border border-brand-line px-md py-[12px]"
            placeholder="e.g. Goa Trip"
            placeholderTextColor={Colors.brandSubtle}
            value={draftCircleName}
            onChangeText={setDraftCircleName}
          />
          <Text className="font-mono text-label-sm text-brand-muted mt-lg mb-sm">{draftMembers.length} members</Text>
          <TouchableOpacity
            className={`mt-xl py-md items-center bg-brand-green rounded-xl ${!draftCircleName.trim() || creatingCircle ? 'opacity-40' : ''}`}
            disabled={!draftCircleName.trim() || creatingCircle}
            onPress={async () => {
              if (creatingCircle) return;
              setCreatingCircle(true);
              try {
                const newCircleId = await addSplitCircleWithMembers(draftCircleName.trim(), draftMembers);
                ToastAndroid.show('Circle created', ToastAndroid.SHORT);
                if (returnTo === 'SplitCreate') {
                  navigation.popTo('SplitCreate', { pickedCircleId: newCircleId }, { merge: true });
                } else {
                  setCreateStep('closed');
                  load();
                }
              } finally {
                setCreatingCircle(false);
              }
            }}
          >
            <Text className="font-inter-medium text-body-md text-white">Save circle</Text>
          </TouchableOpacity>
        </KeyboardAwareScrollView>
      </View>
    );
  }

  return (
    <View className="flex-1 bg-brand-canvas">
      <View className="flex-row items-center justify-between px-container-margin pt-sm pb-md">
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Text className="font-inter text-body-md text-brand-green w-[70px]">‹ Back</Text>
        </TouchableOpacity>
        <Text className="font-inter-bold text-title-lg text-brand-ink">Circles</Text>
        <View className="w-[60px]" />
      </View>

      <KeyboardAwareScrollView
        contentContainerClassName="px-container-margin pb-[48px]"
        showsVerticalScrollIndicator={false}
        enableOnAndroid
        extraScrollHeight={Spacing.lg}
        keyboardShouldPersistTaps="handled"
      >
        {circles.map((c) => (
          <CircleRow
            key={c.id}
            circle={c}
            onDelete={removeCircle}
            onRenamed={load}
            deletingThis={deletingCircleId === c.id}
            onUseCircle={
              returnTo === 'SplitCreate'
                ? (circleId) => navigation.popTo('SplitCreate', { pickedCircleId: circleId }, { merge: true })
                : undefined
            }
          />
        ))}

        <TouchableOpacity
          className="mt-lg py-md items-center bg-brand-green rounded-xl"
          onPress={() => {
            setDraftMembers([]);
            setDraftManualName('');
            setDraftCircleName('');
            setCreateStep('pick-members');
          }}
        >
          <Text className="font-inter-medium text-body-md text-white">+ Create circle</Text>
        </TouchableOpacity>
      </KeyboardAwareScrollView>
    </View>
  );
}
