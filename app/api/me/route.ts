import { NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { getAdminDb } from '../_lib/firebaseAdmin';
import { requireRequestMember } from '../_lib/requestAuth';
import { errorResponse } from '../_lib/routeErrors';
import { teamMemberPath, teamPath } from '../../../lib/team';

function profileRef(uid: string) {
  return getAdminDb().doc(teamPath() + '/privateProfiles/' + uid);
}

export async function GET(request: Request) {
  try {
    const member = await requireRequestMember(request);
    const profile = (await profileRef(member.uid).get()).data();
    return NextResponse.json({
      username: profile?.username || '',
      nickname: profile?.nickname || '',
      photo: profile?.photo || '',
      ledgerName: profile?.ledgerName || member.displayName,
    }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    return errorResponse(error, 'Unable to load your profile.');
  }
}

export async function PATCH(request: Request) {
  try {
    const member = await requireRequestMember(request);
    const body = await request.json();
    const displayName = String(body.displayName ?? '').trim().replace(/\s+/g, ' ');
    const username = String(body.username ?? '').trim().toLowerCase();
    const nickname = String(body.nickname ?? '').trim();
    const photo = body.photo ?? '';
    if (displayName.length < 2 || displayName.length > 60 || nickname.length > 40 ||
        !/^[a-z0-9][a-z0-9_.-]{2,23}$/.test(username)) {
      return NextResponse.json({ error: 'Check your name, username and nickname.' }, { status: 400 });
    }
    if (typeof photo !== 'string' || photo.length > 150000 ||
        (photo && !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/.test(photo))) {
      return NextResponse.json({ error: 'Choose a smaller photo.' }, { status: 400 });
    }
    const db = getAdminDb();
    const profile = profileRef(member.uid);
    const handles = db.collection(teamPath() + '/usernames');
    const saved = await db.runTransaction(async tx => {
      const previous = (await tx.get(profile)).data();
      const owner = await tx.get(handles.doc(username));
      if (owner.exists && owner.get('uid') !== member.uid) return false;
      if (previous?.username && previous.username !== username) {
        tx.delete(handles.doc(previous.username));
      }
      tx.set(handles.doc(username), { uid: member.uid });
      tx.set(profile, { username, nickname, photo, ledgerName: previous?.ledgerName || member.displayName });
      tx.update(db.doc(teamMemberPath(member.uid)), { displayName, updatedAt: FieldValue.serverTimestamp() });
      return true;
    });
    if (!saved) return NextResponse.json({ error: 'Username taken. Choose another.' }, { status: 409 });
    return NextResponse.json({ displayName, username, nickname });
  } catch (error) {
    return errorResponse(error, 'Unable to update your profile.');
  }
}
