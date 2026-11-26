const { fail, idFor, text } = require('./validation')

async function displayProfile(row, media) {
  const fileId = row?.avatarFileId
  return {
    nickname: row?.nickname ?? '',
    avatar: fileId ? (await media.urls([fileId]))[fileId] || '' : '',
    hasAvatar: Boolean(fileId),
  }
}

async function getMyProfile(_, { actor, repo, media }) {
  return displayProfile(await repo.get('profiles', idFor(actor)), media)
}

async function saveMyProfile(input, { actor, repo, media, now }) {
  const hasNickname = Object.hasOwn(input, 'nickname')
  const hasAvatar = Object.hasOwn(input, 'avatarBase64')
  if (!hasNickname && !hasAvatar) fail('请修改昵称或头像后保存')
  const nickname = hasNickname ? text(input.nickname, 24, '昵称') : undefined
  const avatarFileId = hasAvatar && input.avatarBase64 !== null ? await media.storeProfileAvatar(input.avatarBase64) : ''
  const id = idFor(actor)
  const { row, replacedAvatar } = await repo.transaction(async (tx) => {
    const current = await tx.get('profiles', id)
    const next = {
      id,
      nickname: nickname ?? current?.nickname ?? '',
      avatarFileId: hasAvatar ? avatarFileId : current?.avatarFileId ?? '',
      createdAt: current?.createdAt ?? now,
      updatedAt: now,
    }
    await tx.put('profiles', next)
    return { row: next, replacedAvatar: hasAvatar ? current?.avatarFileId : '' }
  })
  if (replacedAvatar && replacedAvatar !== row.avatarFileId) await media.removeProfileAvatar(replacedAvatar)
  return displayProfile(row, media)
}

const profiles = { getMyProfile, saveMyProfile }
module.exports = { profiles }
