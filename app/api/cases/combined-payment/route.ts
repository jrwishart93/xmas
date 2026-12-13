import { NextResponse } from 'next/server';
import { requireRequestMember } from '../../_lib/requestAuth';
import { CaseError, markCasesPaid } from '../../_lib/cases';
import { errorResponse } from '../../_lib/routeErrors';

export async function POST(request: Request) {
  try {
    const member = await requireRequestMember(request);
    const body = await request.json().catch(() => null);
    return NextResponse.json(await markCasesPaid(member, body?.cases));
  } catch (error) {
    return errorResponse(error, 'Could not record payment. Check your cases before paying again.', [CaseError]);
  }
}
