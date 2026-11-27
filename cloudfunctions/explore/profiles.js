const { fail, idFor, text, imageLink } = require('./validation')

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
  const hasUpload = Object.hasOwn(input, 'avatarBase64')
  const hasLink = Object.hasOwn(input, 'avatarLink')
  if (hasUpload && hasLink) fail('请选择上传头像或使用图片链接')
  const hasAvatar = hasUpload || hasLink
  if (!hasNickname && !hasAvatar) fail('请修改昵称或头像后保存')
  const nickname = hasNickname ? text(input.nickname, 24, '昵称') : undefined
  let avatarFileId = ''
  if (hasLink) avatarFileId = imageLink(input.avatarLink)
  else if (hasUpload && input.avatarBase64 !== null) avatarFileId = await media.storeProfileAvatar(input.avatarBase64)
  if (hasLink && !avatarFileId) fail('请填写头像链接')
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
