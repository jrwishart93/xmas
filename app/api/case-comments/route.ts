import { NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { requireRequestMember } from '../_lib/requestAuth';
import { getAdminDb } from '../_lib/firebaseAdmin';
import { CaseError } from '../_lib/cases';
import { errorResponse } from '../_lib/routeErrors';
import { teamPath } from '../../../lib/team';

function validId(value: unknown) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,150}$/.test(value)) {
    throw new CaseError('Invalid case or comment.');
  }
  return value;
}

async function discussion(request: Request) {
  try {
    const member = await requireRequestMember(request);
    const id = validId(new URL(request.url).searchParams.get('case'));
    const db = getAdminDb();
    const ref = db.doc(teamPath() + '/scns/' + id);
    const thread = ref.collection('comments');
    if (request.method === 'GET') {
      if (!(await ref.get()).exists) throw new CaseError('Case no longer available.', 404);
      const snapshot = await thread.orderBy('createdAt').get();
      const comments = snapshot.docs.map(doc => {
        const row = doc.data();
        return {
          id: doc.id, author: row.author, text: row.text, witness: row.witness === true,
          createdAt: row.createdAt.toMillis(),
          canRemove: member.uid === row.uid || member.role === 'admin',
        };
      });
      return NextResponse.json({ comments }, { headers: { 'Cache-Control': 'private, no-store' } });
    }
    const remove = request.method === 'DELETE';
    const body = await request.json().catch(() => null);
    const text = typeof body?.text === 'string' ? body.text.trim() : '';
    if (!remove && (!text || text.length > 500)) throw new CaseError('Use 1–500 characters.');
    const entry = remove ? thread.doc(validId(body?.id)) : thread.doc();
    await db.runTransaction(async tx => {
      const parent = await tx.get(ref);
      if (!parent.exists) throw new CaseError('Case no longer available.', 404);
      const count = Number(parent.get('commentCount') || 0);
      if (remove) {
        const comment = await tx.get(entry);
        if (!comment.exists) throw new CaseError('Comment already removed.', 404);
        if (member.role !== 'admin' && comment.get('uid') !== member.uid) {
          throw new CaseError('You can only remove your own comments.', 403);
        }
        const latest = await tx.get(thread.orderBy('createdAt', 'desc').limit(2));
        const previous = latest.docs.find(doc => doc.id !== entry.id);
        tx.delete(entry);
        tx.update(ref, { commentCount: Math.max(0, count - 1), lastCommentAt: previous?.get('createdAt') ?? null });
      } else {
        tx.create(entry, {
          uid: member.uid, author: member.displayName, text,
          witness: body.witness === true, createdAt: FieldValue.serverTimestamp(),
        });
        tx.update(ref, { commentCount: count + 1, lastCommentAt: FieldValue.serverTimestamp() });
      }
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error, 'Unable to update the discussion.', [CaseError]);
  }
}

export const GET = discussion;
export const POST = discussion;
export const DELETE = discussion;
