import { NextResponse } from 'next/server';
import { getAdminDb } from '../../_lib/firebaseAdmin';
import { requireRequestMember } from '../../_lib/requestAuth';
import { errorResponse } from '../../_lib/routeErrors';
import { TEAM_ID } from '../../../../lib/team';

export async function GET(request: Request) {
  try {
    const member = await requireRequestMember(request);
    const snapshot = await getAdminDb().collection('fundLedger').where('userId', '==', member.uid).get();
    const payments = snapshot.docs.map(doc => doc.data())
      .filter(row => row.teamId === TEAM_ID && row.type === 'payment' && row.amountPence > 0)
      .map(row => ({
        amount: row.amountPence / 100,
        date: row.createdAt?.toMillis?.() || null,
        declared: String(row.note || '').includes('self-declared'),
      }))
      .sort((a, b) => (b.date || 0) - (a.date || 0));
    return NextResponse.json({ payments }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    return errorResponse(error, 'Unable to load your payment records.');
  }
}
