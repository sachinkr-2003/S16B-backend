import env from '../config/env.js';

export const notFound = (req, res) => {
  res.status(404).json({
    success: false,
    message: `Route not found: ${req.originalUrl}`,
  });
};

export const errorHandler = (err, req, res, next) => {
  let statusCode = err.statusCode || (res.statusCode >= 400 ? res.statusCode : 500);
  let message = err.message || 'Internal server error';

  if (err.name === 'MulterError') {
    statusCode = 422;
    if (err.code === 'LIMIT_FILE_SIZE') message = 'Uploaded image is too large (max 10 MB allowed).';
  } else if (err.name === 'ValidationError' || err.name === 'CastError') {
    statusCode = 422;
  }

  const sendJson = () => {
    if (res.headersSent) return;
    res.status(statusCode).json({
      success: false,
      message,
      ...(env.nodeEnv === 'development' && { stack: err.stack }),
    });
  };

  // Drain unread multipart/request body before sending HTTP error to prevent ECONNRESET in browser/proxy
  if (req.readable && !req.readableEnded) {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      sendJson();
    };
    const timer = setTimeout(done, 400);
    req.once('end', done);
    req.once('close', done);
    req.once('error', done);
    req.resume();
    return;
  }

  sendJson();
};

