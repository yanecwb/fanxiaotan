const { randomInt } = require('node:crypto')
const { AppError, fail, idFor, text } = require('./validation')

function nicknameClaimId(nickname) {
  return idFor('profile-nickname', nickname)
}

async function claimNickname(tx, repo, profileId, nickname) {
  const id = nicknameClaimId(nickname)
  const claim = await tx.get('settings', id)
  if (claim) return claim.profileId === profileId

  // Profiles saved before nickname reservations still own their names.
  const [existing] = await repo.list('profiles', { match: { nickname } }, {
    limit: 1, sort: [['createdAt', 'asc'], ['_id', 'asc']],
  })
  if (existing && existing.id !== profileId) return false

  await tx.put('settings', { id, profileId })
  return true
}

async function allocateNickname(tx, repo, profileId) {
  const number = 100000 + parseInt(profileId.slice(0, 8), 16) % 900000
  const nickname = '饭友 ' + number
  if (await claimNickname(tx, repo, profileId, nickname)) return nickname

  for (let attempt = 0; attempt < 3; attempt++) {
    const fallback = '饭友 ' + randomInt(100000000, 1000000000)
    if (await claimNickname(tx, repo, profileId, fallback)) return fallback
  }
  fail('暂时无法分配昵称，请稍后重试', 'UNAVAILABLE')
}

async function writeProfile(tx, repo, { id, current, now, requestedNickname, avatarFileId }) {
  const currentNickname = current?.nickname ?? ''
  let nickname = requestedNickname ?? currentNickname
  const alreadyClaimed = current?.nicknameClaimed && nickname === currentNickname
  if (!nickname || (!alreadyClaimed && !await claimNickname(tx, repo, id, nickname))) {
    if (requestedNickname) fail('该昵称已被使用，请换一个', 'CONFLICT')
    nickname = await allocateNickname(tx, repo, id)
  }

  const next = {
    ...current,
    id,
    nickname,
    nicknameClaimed: true,
    avatarFileId: avatarFileId ?? current?.avatarFileId ?? '',
    createdAt: current?.createdAt ?? now,
    updatedAt: now,
  }
  if (nickname !== currentNickname && currentNickname) {
    if (current.nicknameClaimed) await tx.remove('settings', nicknameClaimId(currentNickname))
    else if (requestedNickname === undefined) next.legacyNickname = currentNickname
  }
  return tx.put('profiles', next)
}

async function ensureMyProfile({ actor, repo, now }) {
  if (!actor) fail('无法识别微信账号，请重新打开小程序', 'UNAUTHORIZED')
  const id = idFor(actor)
  const existing = await repo.get('profiles', id)
  if (existing?.nicknameClaimed) return existing
  return repo.transaction(async (tx) => {
    const current = await tx.get('profiles', id)
    if (current?.nicknameClaimed) return current
    return writeProfile(tx, repo, { id, current, now })
  })
}

function profileAvatarFileId(row) {
  const fileId = row?.avatarFileId
  return typeof fileId === 'string' && fileId.startsWith('cloud://') ? fileId : ''
}

async function displayProfile(row, media) {
  const fileId = profileAvatarFileId(row)
  return {
    nickname: row.nickname,
    avatar: fileId ? (await media.urls([fileId]))[fileId] || '' : '',
    hasAvatar: Boolean(fileId),
  }
}

async function getMyProfile(_, context) {
  return displayProfile(await ensureMyProfile(context), context.media)
}

async function saveMyProfile(input, { actor, repo, media, now }) {
  const hasNickname = Object.hasOwn(input, 'nickname')
  const hasAvatar = Object.hasOwn(input, 'avatarBase64')
  if (Object.hasOwn(input, 'avatarLink')) fail('头像不支持使用外部链接，请直接选择图片')
  if (!hasNickname && !hasAvatar) fail('请修改昵称或头像后保存')
  const requestedNickname = hasNickname ? text(input.nickname, 24, '昵称') : undefined
  const avatarFileId = hasAvatar ? (input.avatarBase64 === null ? '' : await media.storeProfileAvatar(input.avatarBase64)) : undefined
  const id = idFor(actor)
  const { row, replacedAvatar } = await repo.transaction(async (tx) => {
    const current = await tx.get('profiles', id)
    const row = await writeProfile(tx, repo, { id, current, now, requestedNickname, avatarFileId })
    return { row, replacedAvatar: hasAvatar ? current?.avatarFileId : '' }
  }).catch(async (error) => {
    if (avatarFileId && error instanceof AppError) await media.removeProfileAvatar(avatarFileId)
    throw error
  })
  if (replacedAvatar && replacedAvatar !== row.avatarFileId) await media.removeProfileAvatar(replacedAvatar)
  return displayProfile(row, media)
}

const profiles = { getMyProfile, saveMyProfile }
module.exports = { profiles, ensureMyProfile, profileAvatarFileId }
