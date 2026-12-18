import { jest } from '@jest/globals';
import { BadGatewayException, ArgumentsHost } from '@nestjs/common';
import { ProblemDetailsFilter } from '../../platform/src/common/problem-details.filter';

const makeHost = () => {
  const send = jest.fn();
  const response = {
    status: jest.fn(() => response),
    type: jest.fn(() => response),
    send,
  };
  const request = {
    originalUrl: '/api/v1/customers',
    url: '/api/v1/customers',
    headers: {},
    requestId: 'req-1',
  };
  const host = {
    switchToHttp: () => ({
      getResponse: () => response,
      getRequest: () => request,
    }),
  } as unknown as ArgumentsHost;
  return { host, response, send };
};

describe('ProblemDetailsFilter', () => {
  it('keeps a downstream detail instead of the generic message', () => {
    const { host, response, send } = makeHost();

    new ProblemDetailsFilter().catch(
      new BadGatewayException({
        title: 'Bad gateway',
        code: 'BAD_GATEWAY',
        detail: 's2 unavailable: fetch failed',
        requestId: 'req-1',
      }),
      host,
    );

    expect(response.status).toHaveBeenCalledWith(502);
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 502,
        code: 'BAD_GATEWAY',
        detail: 's2 unavailable: fetch failed',
        instance: '/api/v1/customers',
        requestId: 'req-1',
      }),
    );
  });

  it('falls back to the generic detail for an unknown error', () => {
    const { host, send } = makeHost();

    new ProblemDetailsFilter().catch(new Error('boom'), host);

    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 500,
        code: 'INTERNAL_ERROR',
        detail: 'Unexpected failure; no state was changed.',
      }),
    );
  });
});
